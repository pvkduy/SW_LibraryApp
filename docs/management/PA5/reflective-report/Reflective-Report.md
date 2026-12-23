# ShelfHelp: Smart Library Management System

# Reflective Report

**Version:** 1.1  
**Date:** 23/Dec/2026  
**Document Identifier:** SH-RR-PA5  
**Course:** CS300 - CSC13002 - Introduction to Software Engineering | **Team:** HCD (Group 7) | **Process:** Scrum  

---

## Revision History

| Date | Version | Description | Author |
| :--- | :--- | :--- | :--- |
| 12/Dec/2026 | 1.0 | Initial PA5 Reflective Report covering Team Experience, Spec Kit Experience, AI Tools Usage, SDLC Feedback, and Individual Contributions | Team HCD |
| 23/Dec/2026 | 1.1 | Consolidated submitted individual reflections (`24125050`, `24125060`, `24125103`) across Sections 1–5 | Nguyễn Anh Khôi |

---

## Table of Contents

- [1. Team Experience](#1-team-experience)
  - [1.1 What Went Well](#11-what-went-well)
  - [1.2 Challenges Faced and Mitigations](#12-challenges-faced-and-mitigations)
- [2. Spec Kit Experience](#2-spec-kit-experience)
  - [2.1 Adoption in ShelfHelp](#21-adoption-in-shelfhelp)
  - [2.2 Benefits Compared to Traditional Development](#22-benefits-compared-to-traditional-development)
  - [2.3 Limitations Compared to Traditional Development](#23-limitations-compared-to-traditional-development)
- [3. AI Tools Usage](#3-ai-tools-usage)
  - [3.1 Tools Used and Key Contributions](#31-tools-used-and-key-contributions)
  - [3.2 Effective Practices](#32-effective-practices)
  - [3.3 Limitations and Failure Modes Encountered](#33-limitations-and-failure-modes-encountered)
- [4. SDLC Feedback](#4-sdlc-feedback)
  - [4.1 Clarify Early Sprint Artifact Purpose and Provide Model Examples](#41-clarify-early-sprint-artifact-purpose-and-provide-model-examples)
  - [4.2 Consolidate Overlapping Specification Formats](#42-consolidate-overlapping-specification-formats)
  - [4.3 Start Technical Setup and Vertical Slices Earlier (PA2–PA3)](#43-start-technical-setup-and-vertical-slices-earlier-pa2pa3)
  - [4.4 Formalize Scope Pruning and Live Browser & Real-Data Verification](#44-formalize-scope-pruning-and-live-browser--real-data-verification)
  - [4.5 Standardize Cross-OS Dev, Diagramming, and PDF Tooling](#45-standardize-cross-os-dev-diagramming-and-pdf-tooling)
  - [4.6 Refocus AI Usage Reports on Verification Rather Than Prompt Volume](#46-refocus-ai-usage-reports-on-verification-rather-than-prompt-volume)
- [5. Individual Contributions](#5-individual-contributions)
  - [5.1 Nguyễn Anh Khôi (24125060)](#51-nguyễn-anh-khôi-24125060)
  - [5.2 Lê Văn Vĩ (24125050)](#52-lê-văn-vĩ-24125050)
  - [5.3 Lê Minh Thuận (24125105)](#53-lê-minh-thuận-24125105)
  - [5.4 Nguyễn Minh Phú (24125103)](#54-nguyễn-minh-phú-24125103)
  - [5.5 Phạm Võ Khang Duy (24125098)](#55-phạm-võ-khang-duy-24125098)

---

## 1. Team Experience

**Performed by:** Team HCD (consolidated from submitted individual reflections `24125050`, `24125060`, `24125103`) | **Reviewed by:** Team HCD | **Edited by:** Nguyễn Anh Khôi

Over ten weeks and five consecutive Scrum sprints (PA1–PA5), Team HCD (Group 7) planned, specified, built, and verified **ShelfHelp**, a full-stack university library management system spanning **31 active use cases** (after retiring the original `UC-32` policy-configuration item), **33 PostgreSQL migrations**, **51 Supabase Edge Functions**, **11 `pg_cron` scheduled jobs**, a **pgvector + Google Gemini RAG assistant**, **11 `pgTAP` database test suites**, and **Playwright E2E tests**.

### 1.1 What Went Well

- **Shift from grade-driven assignments to systematic product development:** Applying a structured software engineering process end-to-end helped the team look beyond building a minimal demo to fulfill rubric items and instead think about real-world workflows, daily usability, and building a cohesive product that could realistically be deployed with further investment.
- **Growing into Scrum and structured coordination:** Although Scrum ceremonies and weekly meetings felt awkward during the first few sprints because the team was unfamiliar with Agile, maintaining regular Sprint Planning, Jira tracking, and Sprint Reviews gradually became natural and gave every sprint clear deliverables.
- **Decisive early architecture pivot (`DEC-LOG-01`):** Recognizing in Sprint 2 that our initial Flask + Firebase draft would hit paid-tier cron limits and lacked relational locking and Vietnamese full-text search, we pivoted early to a unified **Supabase** stack (PostgreSQL + RLS + Edge Functions + `pg_cron` + `pgvector`), giving the whole team atomic SQL transactions, immutable audit logs, diacritic-insensitive search, and vector similarity search in one platform.
- **Clear vertical feature ownership:** Splitting the codebase into cohesive end-to-end slices—Authentication & Reader Catalog/Cart/Checkout (`001a`, `002`, `004`), Admin Books & Inventory/Suggestions/Acquisitions/Analytics (`008`, `UC-16`, `UC-24`, `UC-25`, `UC-27`), Admin Circulation/Queues/Ledger, Reader Loans/Profile/Notifications, and Architecture/UI/ShelfHelp AI—enabled parallel progress while keeping business rules consistent from SQL to React.
- **Automated CI verification and honest late-sprint auditing:** Enforcing `oxlint`, strict TypeScript compilation, `npm run verify` (`spec-matrix` checking `108/108` FR coverage), `npm run seed:books:check`, `npm run build`, and `pgTAP` suites alongside explicit compliance audits (`0014_uc_alignment_fixes.sql`, `PA5-Scope-Cuts.md`, `B009`/`B010` checkout defect verification) caught cross-layer issues and real-world data/UI bugs before demo day.

### 1.2 Challenges Faced and Mitigations

- **Over-ambitious early scope and unmanageable Admin workflows (PA2–PA3):** Assuming initially that coding agents would make development effortless led to overly ambitious plans—especially on the Admin side, where disconnected features piled up on paper without concrete screen flows or clear links to reader workflows. This came to a head during PA3 around midterms, when specifying every use case and UI prototype exposed how unwieldy the design had become. Pruning the admin scope (v1.3 simplification) and removing unnecessary architectural complexity made the system far more coherent and manageable.
- **Tight semester schedules and coordination friction:** Because all five members shared the same demanding course load, deliverables were frequently completed and reviewed on tight timelines, affecting first-pass quality and requiring repeated reminders, follow-ups, and cross-document consistency sweeps by the team leader. Splitting audit fixes, verification, and demo preparation earlier in the final week eased this bottleneck in PA5.
- **Parallel database migration and cross-OS environment collisions:** Concurrent schema work produced duplicate migration numbers (`0005`–`0010`, `0013`), while Windows vs. macOS differences introduced Windows `winnat` port exclusions (`54238–54337`), stale Docker port bindings, PowerShell UTF-8 piping quirks, and `[auth.email] enable_signup = false` blocking local sign-in. Enforcing strictly forward-only migrations (`0013`–`0033`), standardizing local ports (`55321`–`55324`), and verifying every pull with `supabase db reset` and `pgTAP` stabilized daily work.
- **Divergence between Figma mockups, security hardening, and specs:** Late spec v1.3 updates (mandatory damage evidence photos in `UC-22`, Operator tracking in `UC-26`, removing table previews in `FR-ANLY-04`, full-line receiving in `UC-25`) diverged from earlier Figma screens, and server-authoritative write/RLS hardening (`0012`, `0015`, revoking `books.embedding`) exposed latent `.select('*')` `42501` failures on Book Detail pages. Running explicit UI-vs-spec gap audits before coding, introducing `BOOK_SAFE_COLUMNS`, and codifying privilege assertions in `pgTAP` eliminated regressions.
- **Real-world catalog data quality and external API noise:** Seeding realistic catalog records via OpenLibrary introduced noisy ISBN matches overwriting local books, MARC-8/NFD Vietnamese diacritic corruption, off-category Vietnamese fallback results, and thin descriptions. We resolved this by making `lookup-isbn` local-DB-first, enforcing `npm run seed:books:check`, normalizing 191 real books to Unicode NFC, replacing 22 off-category Vietnamese entries, and precomputing 200 offline Gemini embeddings in `seed_embeddings.sql`.

---

## 2. Spec Kit Experience

**Performed by:** Team HCD (consolidated from submitted individual reflections `24125050`, `24125060`, `24125103`) | **Reviewed by:** Team HCD | **Edited by:** Nguyễn Anh Khôi

### 2.1 Adoption in ShelfHelp

Our team initialized **GitHub Spec Kit** (`src/speckit/`) in PA2, ratified an eight-principle project constitution (`constitution.md`), authored a consolidated full specification (`SHELFHELP_FULLSPEC.md`), and decomposed requirements into **21 modular feature specifications** (`000-core` through `014-platform`, cleanly separated across Reader and Admin sides). We paired this with `spec-matrix.mjs` inside `npm run verify` to enforce `108/108` FR traceability on every commit.

### 2.2 Benefits Compared to Traditional Development

- **Faster implementation, shifting focus from boilerplate to product ideas:** Spec-driven development simplified tedious implementation work and let developers spend more energy developing, refining, and organizing product ideas rather than writing repetitive scaffolding from scratch.
- **Concrete, unambiguous contract across teammates and AI tools:** Numbered requirements (`FR-*`), policy codes (`POL-07`, `POL-12`, `POL-13`, `POL-17`), design decisions (`DEC-*`), and edge cases (`EC-*`) removed guesswork on validation bounds, error codes (`DEBT_HOLD`, `LIMIT_REACHED`, `NOT_AVAILABLE`), concurrency locking (`FOR UPDATE SKIP LOCKED`), and immutable audit rules.
- **Clear spec-over-mockup conflict resolution and structured auditing:** When Figma prototypes omitted required modals, states, or audit fields, the specification baseline provided an objective tie-breaker. Comparing live code directly against numbered acceptance criteria also made late-sprint compliance audits effective at surfacing subtle policy bugs (such as `B009` non-member 14-day/member fee bugs and `B010` counter-payment confirmation gaps).
- **Stronger AI output accuracy and automated traceability:** Feeding modular Spec Kit files into prompts yielded far more coherent SQL triggers, RPCs, Edge Functions, and `pgTAP` assertions than open-ended prompting, while `spec-matrix.mjs` prevented silent requirement drift.

### 2.3 Limitations Compared to Traditional Development

- **Debugging remains time-consuming regardless of approach:** While Spec Kit accelerated initial feature generation, diagnosing cross-layer bugs, integration regressions, and edge-case mismatches still demanded substantial hands-on engineering time.
- **Heavy synchronization overhead across parallel document trees:** Maintaining 21 Spec Kit feature specs alongside 31–32 RUP Use-Case files, a Vision Document, four C4/Deployment documents, and `Test-Plan.md` created significant clerical overhead whenever scope changed (such as retiring `UC-32`, v1.3 Admin pruning, or PA5 scope cuts).
- **Early over-specification creates later cleanup work:** Locking in ambitious secondary infrastructure details (Sentry, Cloudflare Turnstile, Vitest/MSW, async embedding queues) during PA2 before hitting real schedule constraints forced formal scope-cut and reconciliation passes in PA5.
- **Specs cannot catch runtime, browser, or external-API defects:** Detailed specifications could not predict PostgreSQL column-grant `42501` edge cases (`books.embedding`), Windows Chromium `<select>` vertical misalignment, `box-sizing: border-box` mobile overflow, UTC-vs-local `<input type="date">` shifts, or noisy OpenLibrary ISBN responses—and generated `TS-*` scenarios still had to be refined manually around concrete seeded records and live UI steps.

---

## 3. AI Tools Usage

**Performed by:** Team HCD (consolidated from submitted individual reflections `24125050`, `24125060`, `24125103`) | **Reviewed by:** Team HCD | **Edited by:** Nguyễn Anh Khôi

### 3.1 Tools Used and Key Contributions

Across PA1–PA5, team members used **Google Antigravity** (Gemini models), **OpenCode CLI**, **LLM web interfaces**, and **GitHub Copilot** under course academic-integrity guidelines. AI assisted across four main areas:

1. **Documentation, specifications, and standards verification:** Compiling documents from team ideas, structuring PA1–PA3 deliverables, verifying technical standards (RFC 7807, ISO 2108, ISO 8601, integer VND), validating 5-view UML Use-Case Diagrams, and tracing cross-document impact during scope changes.
2. **Figma-to-React and full-stack vertical scaffolding:** Translating Figma prototypes and Spec Kit files into React Reader/Admin views, shared TypeScript helpers, PostgreSQL migrations/RPCs, Deno Edge Functions, and `pgTAP` regression suites across Authentication (`001a`), Catalog/Cart/Checkout (`002`, `004`), Inventory/Suggestions/Acquisitions/Reports (`008`, `UC-16`, `UC-24`/`UC-25`, `UC-27`), and `UC-02` sign-in lockout (`0029`).
3. **Deterministic catalog seeding and offline AI embeddings:** Building `seed-books.mjs` and `fetch-real-books.mjs` to generate and curate 200 real English/Vietnamese books (566 copies) with Mod-10 ISBN checks, collision guards, Unicode NFC cleanup, and 200 offline `gemini-embedding-001` vectors in `seed_embeddings.sql`.
4. **Compliance auditing, live QA, and environment triage:** Cross-checking live React/SQL code against RUP specs (`B009`, `B010`), resolving browser/CSS layout defects from live screenshots, and diagnosing Docker/Windows `winnat` port conflicts, GoTrue auth config issues, and Deno strict TypeScript errors.

### 3.2 Effective Practices

- **Maintaining human judgement and clear creative control:** AI was most valuable when treated as an accelerator for drafting and diagnosis rather than an autopilot; consistent product quality still depended on clear human intention, careful review, and willingness to reject or rework generated output.
- **Auditing designs against specs before generating code:** Comparing Figma mockups against Spec Kit and RUP rules first (e.g., `SCRUM-80`, `SCRUM-86`) prevented building incomplete screens and surfaced missing views before code was written.
- **Grounding prompts in authoritative artifacts and live screenshots:** Citing exact spec IDs, migration files, and real browser screenshots enabled fast root-cause diagnosis of subtle CSS and SQL issues instead of blind guessing.
- **Separating AI generation from deterministic verification:** Every AI-assisted change was validated through deterministic checks—`pgTAP` suites (`166/166` assertions after `0031`), `npm run seed:books:check` (catching 10 Vietnamese `hoa` search collisions automatically), `npm run verify`, `npm run lint`, `npm run build`, offline `supabase db reset`, and hands-on browser walkthroughs.

### 3.3 Limitations and Failure Modes Encountered

- **Syntactically clean SQL and TypeScript with runtime/security defects:** Generated code used `.select('*')` on `public.books` (triggering `42501` and 404 on Book Detail pages), evaluated `v_copy.id is null` on an unassigned PL/pgSQL `record`, and left unchecked array indexing in Deno TypeScript (`TS2532`).
- **Over-scoping outside assigned boundaries:** Without strict file boundaries, agents occasionally scaffolded screens belonging to teammates' modules or drafted sections for other team members, requiring rollbacks and tighter scoping.
- **CSS and browser-engine blind spots:** Generated stylesheets passed code review while failing in live browsers—missing `box-sizing: border-box` causing mobile horizontal overflow on `/suggestions`, global `App.css` button padding squishing SVG icon buttons, and `min-height` without `height`/`line-height` misaligning `<select>` text on Windows Chromium.
- **Non-compliant UML, external data noise, and timezone/OS edge cases:** Early PA3 diagrams used flowchart shapes instead of strict UML notation; automated catalog scripts initially pulled 30 MARC-8 diacritic-corrupted titles and 22 off-category Vietnamese entries; and generated code missed Windows PowerShell UTF-8 piping quirks and used UTC `.slice(0, 10)` date formatting that shifted UTC+7 dates by one day.
- **First-pass spec omissions:** Initial implementations missed 20/page pagination (`p_limit: 40`), left a placeholder `"Maya L."` fallback review, allowed non-members 14-day loan durations / overcharged Premium members (`B009`), and omitted counter-payment instructions (`B010`) until caught in dedicated UC audits.

---

## 4. SDLC Feedback

**Performed by:** Team HCD (consolidated from submitted individual reflections `24125050`, `24125060`, `24125103`) | **Reviewed by:** Team HCD | **Edited by:** Nguyễn Anh Khôi

Overall, the five-PA Scrum structure provided strong end-to-end engineering experience—from problem framing and specification through implementation, automated testing, and demonstration. Based on our hands-on experience across PA1–PA5, we offer six constructive suggestions:

### 4.1 Clarify Early Sprint Artifact Purpose and Provide Model Examples

- **Observed issue:** During the first few sprints, the practical purpose of documents such as the Project Plan and Vision Document was not always clear, making creating and keeping them synchronized across later sprints feel like a tedious obligation. Moreover, the lack of concrete examples of expected sprint outcomes left the team guessing how deliverables should look and evolve.
- **Suggested improvement:** Explain upfront how each PA artifact connects to downstream development, and share anonymized past submissions from a model senior group so students can see how a project is expected to grow from early ideas into designs and working features across PA1–PA5.

### 4.2 Consolidate Overlapping Specification Formats

- **Observed issue:** Maintaining 21 Spec Kit feature files in parallel with 31–32 RUP Use-Case specs, a Vision Document, and four C4/Deployment documents created heavy repetitive synchronization work whenever requirements or scope evolved in PA4–PA5, diverting time from testing and UX polish.
- **Suggested improvement:** Designate **Spec Kit feature specs** as the single canonical source for detailed functional requirements and acceptance criteria, while keeping the Vision and C4 documents lightweight and focused strictly on high-level scope and architectural trade-offs.

### 4.3 Start Technical Setup and Vertical Slices Earlier (PA2–PA3)

- **Observed issue:** Because PA1–PA3 are predominantly documentation-heavy (with only one functional requirement implemented by Week 6), most database schema design, RLS hardening, migration coordination, and full-stack integration got compressed into PA4–PA5—amplifying merge conflicts, migration collisions, and late rework (such as our Firebase-to-Supabase pivot and PA3 admin scope pruning).
- **Suggested improvement:** Introduce a lightweight **"Walking Skeleton" by PA2–PA3** (working local Docker/Supabase stack, CI pipeline, baseline auth, and 1–2 vertical CRUD + DB-test slices) alongside early wireframes so infrastructure, migration habits, and UX scope settle before full-scale implementation ramps up.

### 4.4 Formalize Scope Pruning and Live Browser & Real-Data Verification

- **Observed issue:** Teams naturally over-design speculative features early before hitting real schedule and platform constraints, and AI-assisted code that passes linters and typechecks can still fail in live browsers due to CSS quirks, timezone shifts, or messy real-world external API data.
- **Suggested improvement:** Add an explicit **PA4 Scope-Pruning Review** (normalizing documented cuts like `PA5-Scope-Cuts.md` without penalty) paired with a mandatory **live verification checkpoint** (real seeded data + desktop/mobile browser walkthrough + clean DB reset test) alongside automated test suites.

### 4.5 Standardize Cross-OS Dev, Diagramming, and PDF Tooling

- **Observed issue:** Considerable non-educational effort went into troubleshooting Windows vs. macOS Docker/Supabase port conflicts (`winnat` ranges), PowerShell vs. bash command differences, dense Mermaid C4 diagram layouts, and custom Markdown-to-PDF rendering scripts.
- **Suggested improvement:** Provide an optional starter template with standardized local port conventions, cross-platform npm scripts, and a shared Markdown-to-PDF export script, and consider allowing alternative diagram-as-code tools (e.g., D2, PlantUML, Structurizr DSL) for dense C4 diagrams.

### 4.6 Refocus AI Usage Reports on Verification Rather Than Prompt Volume

- **Observed issue:** Writing lengthy narrative prompt logs alongside sprint meeting minutes, Jira snapshots, and Git logs creates heavy administrative overhead when developers iterate across dozens of short debugging prompts.
- **Suggested improvement:** Replace verbose prompt logs with a concise, standardized **AI Verification & Defect Log** highlighting what was delegated, concrete cases where AI was wrong, and the deterministic tests or live checks proving the student's fix.

---

## 5. Individual Contributions

**Performed by:** All Team Members (Self-Authored Reflections; `5.1`, `5.2`, `5.4` synced from submitted individual reports) | **Reviewed by:** Team HCD | **Edited by:** Team HCD

### 5.1 Nguyễn Anh Khôi (24125060)

I served as Team Leader, UI/UX designer and Scrum facilitator, and I took an active part in both managing and building the project. Regarding team coordination, I set up our Jira board and meeting templates, made sure everyone knew the PA tasks during each sprint planning, and reviewed each member's work before submission, either requesting them to make changes or revising it myself. I was also responsible for synthesizing the specifications from the initial proposal and the TA's suggestions, which guided our development and documentation throughout. I also conducted research and made key architecture decisions, for example the migration from Firebase to Supabase and Postgres. When the project became messy, I personally reviewed it, decided what to keep and what to cut, and cleaned it up. I designed the user flows and interfaces for both the user and admin sides, reducing and organizing the admin features so they were more intuitive and simpler to use. In PA4 and PA5, I proactively maintained consistency among the architecture documents, use case specifications, other documentation, and the submitted codebase to prevent any drastic deviations. For the final submission, I handled quality assurance and refined the UI across both modes, as well as identifying any implementation gaps to fill. This experience taught me that effective teamwork requires patience and persistence, and making a well-rounded product requires meticulousness and sustained effort. I did put a lot of effort into this project because I wanted it to be a careful piece of work that met my own standards, not just AI output submitted without proper review.

### 5.2 Lê Văn Vĩ (24125050)

Across PA1–PA5, I authored the PA1 Project Proposal (`bc595c6`), PA2 Vision Document (`f60a199`, `2271883`, `aeb92cc`), and PA3 5-view UML Use-Case Diagrams alongside `Changes.md` and the UC-32 retirement cleanup (`d06e7e4`, `ceaee00`, `09bf461`, `b8d39cc`, `27eb44c`). In PA4, I implemented the complete Admin Books & Inventory workspace (`008-inventory`: `UC-19`, `UC-22`, `UC-26`, `POL-13`), including `0005_inventory.sql`, Edge Functions, all five React tabs (`Catalog`, `Copies`, `Import`, `History`, `Write-offs`), SQL migration reconciliation (`0005`–`0010`), and CI/UI fixes (`0dc5ea6`–`9fb2724`). In PA5, I built Reader Book Suggestions (`UC-16`: `0028_reader_suggestions_uc16.sql`, `submit-suggestion`, `withdraw-suggestion`, `SuggestionsPage`), upgraded Admin Acquisitions (`UC-24`/`UC-25`) and Dashboard/Reports (`UC-27`) with `Plus Jakarta Sans` typography and `43/43` passing `pgTAP` assertions (`aadc3cd`), delivered the PA5 unimplemented feature completion (`0031_pa5_unimplemented_completion.sql`, `job-email-outbox`, `ErrorBoundary`, `OfflineBanner`, `166/166` `pgTAP` assertions) and PA5 documentation/architecture synchronization (`a9216d1`), hardened `lookup-isbn` to query our local database first and fixed the `BookEditorModal` layout (`8f028a3`), and curated the 200-book real English/Vietnamese catalog with 200/200 offline `gemini-embedding-001` vectors (`seed.sql`, `seed_embeddings.sql`), concrete `docs/demoplan.md` mappings, MARC-8 diacritic and category fixes, upgraded descriptions, and Admin `<select>` alignment fixes (`19ba5d9`, `c3759f7`, `d599cd5`). Working end-to-end from early requirements modeling through PostgreSQL RPCs, live browser QA, and real-world Vietnamese/English data curation taught me that clean architecture and AI speed only pay off when backed by strict spec-over-mockup discipline, deterministic database tests, and hands-on inspection of the running application.

### 5.3 Lê Minh Thuận (24125105)

As Project Manager and Developer, I tracked sprint milestones and co-authored the RUP Use-Case Specifications while implementing the Admin Circulation, Handover, Return, Overdue Reminders, Reservation Queues, Financial Ledger, and Student/Audit management workflows (`UC-20`, `UC-21`, `UC-23`, `UC-28`–`UC-31`) across PostgreSQL RPCs, Deno Edge Functions, and React admin screens. In PA5, I also conducted the comprehensive 32-use-case completeness audit (`PA5-UC-Completeness-Audit.md`) that identified and resolved eight critical cross-layer defects (`BUG-01`–`BUG-08`), stabilized the GitHub Actions CI pipeline, and hardened transactional RPCs with `FOR UPDATE` locks and server-authoritative privilege checks. Building financial and physical-lending workflows taught me how subtle database semantics—concurrency locking, Vietnam timezone alignment, fine reconciliation, and RLS enforcement—directly determine system correctness. Pairing AI co-pilots with Spec Kit also showed me that rapid code generation delivers real value only when backed by disciplined regression testing (`pgTAP`) and systematic audits.

### 5.4 Nguyễn Minh Phú (24125103)

As Frontend and Backend Lead, I implemented the PA3 Spec Kit Authentication module (`001a-accounts-reader`), built the PA4 Reader Catalog, Vietnamese diacritic-insensitive search (`POL-17`), Barcode Scanner, Wishlist, Borrowing Cart, and Atomic Checkout suite (`002-catalog-search`, `004-cart-checkout`), created the deterministic 200-book/566-copy seed generator (`SCRUM-81`), and delivered `UC-02` *"Keep me signed in"* with server-enforced retry lockout (`SCRUM-91`, migration `0029`) in PA5. I also ran line-by-line Use-Case compliance audits (`0014_uc_alignment_fixes.sql`), executed `UC-10` checkout verification logging defects `B009` and `B010`, and authored the PA1 Koha staff survey alongside `Project-Plan.md` reviews. Designing `FOR UPDATE SKIP LOCKED` checkout transactions, column-level RLS queries, and deterministic seed collision guards taught me how database security, concurrency control, and test-fixture stability interact across the entire stack. Troubleshooting real Windows Docker/Supabase Auth issues and auditing AI-assisted code against RUP specs reinforced that generated code must always be verified live in both the database and browser before merging.

### 5.5 Phạm Võ Khang Duy (24125098)

As AI Lead and Developer, I initialized the repository, set up Spec Kit and drafted the initial project `constitution.md`, co-authored the Software Development Plan and RUP Use-Case Specifications (`UC01`–`UC32`), and implemented core Reader lifecycle features covering Loans, Overdue Fines, Renewals, Reviews (`005a`/`006a`), Profile, Membership (`UC-05`), Active Sessions (`UC-32`), and the Notification Center with automated email/notification jobs (`UC-28`). I also debugged end-to-end integration issues connecting Reader fine payment and loan renewal flows with Admin desk return procedures and immutable receipt constraints across migrations `0016`–`0024`. This experience taught me how specification-driven development keeps database constraints, Edge Functions, and UI workflows aligned across a five-person team even as requirements evolve. Iterating through real constraint failures and migration dependencies with GitHub Copilot also taught me to verify business rules independently across both Reader and Admin perspectives rather than accepting the first passing fix as complete.
