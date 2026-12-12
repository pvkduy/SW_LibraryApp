# ShelfHelp: Smart Library Management System

# Reflective Report

**Version:** 1.0  
**Date:** 12/Dec/2026  
**Document Identifier:** SH-RR-PA5  
**Course:** CS300 - CSC13002 - Introduction to Software Engineering | **Team:** HCD (Group 7) | **Process:** Scrum  

---

## Revision History

| Date | Version | Description | Author |
| :--- | :--- | :--- | :--- |
| 12/Dec/2026 | 1.0 | Initial and final PA5 Reflective Report covering Team Experience, Spec Kit Experience, AI Tools Usage, SDLC Feedback, and Individual Contributions | Team HCD |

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
  - [4.1 Re-sequence Technical Spikes and Wireframes Before Specification Lock-In](#41-re-sequence-technical-spikes-and-wireframes-before-specification-lock-in)
  - [4.2 Consolidate Overlapping Specification Formats](#42-consolidate-overlapping-specification-formats)
  - [4.3 Shift Implementation Earlier to Reduce the PA4–PA5 Compression](#43-shift-implementation-earlier-to-reduce-the-pa4pa5-compression)
  - [4.4 Relax Mermaid-Only Constraints for Dense C4 Diagrams and Standardize PDF Tooling](#44-relax-mermaid-only-constraints-for-dense-c4-diagrams-and-standardize-pdf-tooling)
  - [4.5 Refocus AI Usage Reports on Verification Rather Than Prompt Volume](#45-refocus-ai-usage-reports-on-verification-rather-than-prompt-volume)
- [5. Individual Contributions](#5-individual-contributions)
  - [5.1 Nguyễn Anh Khôi (24125060)](#51-nguyễn-anh-khôi-24125060)
  - [5.2 Lê Văn Vĩ (24125050)](#52-lê-văn-vĩ-24125050)
  - [5.3 Lê Minh Thuận (24125105)](#53-lê-minh-thuận-24125105)
  - [5.4 Nguyễn Minh Phú (24125103)](#54-nguyễn-minh-phú-24125103)
  - [5.5 Phạm Võ Khang Duy (24125098)](#55-phạm-võ-khang-duy-24125098)

---

## 1. Team Experience

**Performed by:** Lê Minh Thuận, Nguyễn Anh Khôi | **Reviewed by:** Team HCD | **Edited by:** Lê Minh Thuận

Over ten weeks and five consecutive Scrum sprints (PA1–PA5), Team HCD (Group 7) designed, specified, built, and verified **ShelfHelp**, a full-stack university library management system spanning **32 use cases (`UC-01`–`UC-32`)**, **33 PostgreSQL migrations**, **50 business Supabase Edge Functions**, **11 `pg_cron` scheduled jobs**, a **pgvector + Google Gemini RAG assistant**, **10 `pgTAP` test suites (166 assertions)**, and **4 Playwright E2E suites**.

### 1.1 What Went Well

- **Consistent Scrum discipline and 100% meeting attendance:** All five members attended every Sprint Planning, bi-weekly Scrum sync, and Sprint Review across PA1–PA5. Tracking every work item on Jira with clear ownership allowed the team to hit 100% completion of planned sprint tasks across PA2 (12/12), PA3 (10/10), and PA4 (12/12) before reaching code completion in PA5.
- **Decisive early architecture pivot (`DEC-LOG-01`):** During Sprint 2 Scrum #1, the team recognized that our initial Flask + Firebase/Firestore prototype would hit paid-tier walls for scheduled jobs and lacked native relational joins, transactional locks, and Vietnamese full-text search. Rather than forcing workarounds, we pivoted early to a unified **Supabase** stack (PostgreSQL, RLS, Auth, Storage, Edge Functions, `pg_cron`, `pgvector`) and retired the legacy scaffold before core business logic accumulated.
- **Clear vertical feature ownership paired with Four-Eyes review:** Dividing implementation by domain slice—Catalog/Cart/Checkout, Admin Circulation/Queues/Ledger, Admin Inventory/Acquisitions/Analytics, Reader Loans/Profile/Membership/Notifications, and UI/UX Architecture/ShelfHelp AI—prevented duplicate work and enabled parallel development and demo recording. Enforcing a distinct performer and reviewer on every deliverable caught inconsistencies before submission.
- **Structured mid-project audits and pragmatic scope cuts:** Instead of letting technical debt accumulate invisibly until demo day, the team ran formal reconciliation audits (`Architecture-Implementation-Reconciliation.md`, `PA5-UC-Completeness-Audit.md`) and documented explicit scope simplifications (`PA5-Scope-Cuts.md`). This process surfaced and resolved eight critical cross-layer defects (`BUG-01`–`BUG-08`), completed all five previously unimplemented use cases (`UC-16`, `UC-24`, `UC-25`, `UC-27`, `UC-31`), and replaced low-value external plumbing (Sentry, Cloudflare Turnstile, Vitest/MSW, `embed-queue`) with platform-native Supabase capabilities.
- **Automated CI verification as a shared safety net:** Establishing `.github/workflows/ci.yml` (`oxlint`, TypeScript typecheck, `spec-matrix`, `pgTAP`, and Playwright smoke tests) gave the team objective merge criteria whenever five developers modified overlapping tables, RPCs, and frontend routes.

### 1.2 Challenges Faced and Mitigations

- **Fluid requirements and over-scoped Admin workflows in PA2–PA3:** Feature flows were not fully locked during PA2 Scrum #1, delaying the Vision Document. In PA3, the initial Admin design included excessive screens and controls (e.g., runtime Policy Settings, multi-provider acquisition workflows, dense Books controls) that became visibly unwieldy only once UI prototypes were built. We mitigated this through the v1.3 Admin simplification and PA5 scope-cut pass, synchronizing changes across `Changes.md` and downstream artifacts.
- **Parallel database migration and local environment collisions:** Concurrent work on a shared Supabase schema caused duplicate migration numbers (e.g., `0005_inventory.sql` on branch `milu` colliding with `main`, and duplicate `0013` migrations), local port conflicts caused by Windows `winnat` port exclusions (`60021–60024` vs. `54321` breaking CI), and a `config.toml` flag (`[auth.email] enable_signup = false`) inadvertently blocking local email sign-in. We resolved these by enforcing forward-only migrations (`0013`–`0033`), standardizing local stack ports (`55321`–`55324`), and verifying every pull against `npm run db:reset` and `npm run db:test`.
- **Cross-layer regressions from late security hardening:** Enforcing server-authoritative writes (`0012_server_authoritative_writes.sql`, `0015_restrict_client_write_policies.sql`) and revoking `books.embedding` (`DEC-LOG-05`) exposed latent client bugs—such as `.select('*')` returning `42501` (404 on every book detail page) and anonymous Student ID login failing under RLS. Communicating breaking database policy changes explicitly in Scrum syncs and codifying privilege assertions in `pgTAP` stopped regressions from recurring.
- **Uneven workload distribution and late-sprint integration crunches:** Early sprints concentrated repository administration, documentation unification, and Mermaid diagram polishing disproportionately on the team leader. Likewise, finishing complex code modules near the PA4 deadline compressed the buffer for cross-document consistency checks. In PA5, we addressed this by splitting audit remediation, PDF verification, and demo seeding across teammates earlier in the final week.

---

## 2. Spec Kit Experience

**Performed by:** Phạm Võ Khang Duy, Nguyễn Minh Phú | **Reviewed by:** Nguyễn Anh Khôi | **Edited by:** Lê Minh Thuận

### 2.1 Adoption in ShelfHelp

We initialized **GitHub Spec Kit** (`specify-cli`) in `src/speckit/` during PA2, ratified an eight-principle project constitution (`src/speckit/.specify/memory/constitution.md`, evolved from `v1.0.0` to `v1.2.0`), and authored an authoritative full specification (`SHELFHELP_FULLSPEC.md`, covering 108 FRs, 58 design decisions, and 19 business policies). To make the spec workable across five developers, we decomposed it into **21 modular feature specifications** (`000-core` through `014-platform`, cleanly separated by `a`-reader and `b`-admin sides) and added a `spec-matrix` script inside `npm run verify` to verify FR coverage on every push.

### 2.2 Benefits Compared to Traditional Development

- **Unambiguous shared contract for parallel development and AI agents:** In traditional student projects, business rules live informally in chat messages or developers' heads, causing drift between frontend and backend. With Spec Kit, explicit IDs (`FR-*`, `POL-*`, `DEC-*`, `EC-*`) and non-negotiable constitutional principles—such as Principle I (*Real-World Lending Fidelity*), Principle II (*RBAC by Default*), and Principle VI (*Server-Writes-Only*)—ensured all five members implemented consistent behavior for complex rules like atomic copy locking (`FOR UPDATE SKIP LOCKED`), fine caps, FIFO reservation promotion, and immutable financial receipts.
- **Higher-quality AI code generation:** Feeding Spec Kit feature specs (`002-catalog-search`, `007-circulation`, `008-inventory`) directly to AI coding agents produced dramatically more coherent database schemas, Edge Function error contracts (`{ error: { reason, message, details } }`), and test cases than free-form prompting.
- **Disciplined deviation management:** Constitution Principle VIII (*Spec-Fidelity and Recorded Deviations*) required us to log architectural departures in `docs/DECISIONS.md` (`DEC-LOG-01` through `DEC-LOG-06`) rather than letting code silently contradict design documents. This made trade-offs transparent during reviews and live Q&A.
- **Systematic auditing and edge-case discovery:** Having numbered edge cases (`EC-01`–`EC-20`) and test scenarios (`TS-*`) enabled repeatable gap audits late in PA4 and PA5, catching subtle policy violations (such as non-members selecting 14-day loans, counter checkouts receiving 30-minute instead of 48-hour deadlines, or damaged copies retaining reservation holds) that traditional ad-hoc testing often misses.

### 2.3 Limitations Compared to Traditional Development

- **High synchronization overhead when scope evolves:** Specification-driven development assumes relatively stable requirements, yet real academic projects discover constraints iteratively. Every structural adjustment—the PA2 Firebase-to-Supabase pivot, the v1.3 Admin pruning, and the PA5 scope cuts—required cascading updates across `SHELFHELP_FULLSPEC.md`, split `specs/*/spec.md`, `constitution.md`, RUP `UC01–UC32`, the Vision Document, and C4 architecture documents. Keeping all layers strictly aligned consumed substantial non-coding effort.
- **Friction with exploratory UI/UX iteration:** Writing detailed functional specs before validating wireframes meant we spent effort specifying complex Admin screens that were later cut once Figma mockups revealed poor usability. Traditional prototype-first workflows surface UX bloat much cheaper and earlier.
- **Redundancy alongside course RUP deliverables:** Spec Kit's feature-oriented workflow (`constitution → spec → plan → tasks`) overlapped heavily with the course's traditional RUP deliverables (`Vision Document` + 32 `UC` specifications). Maintaining two parallel specification trees increased clerical work and created temporary contradictions (such as overdue fine rate drift between `2,000 VND/day` in specs and `5,000 VND/day` in early code).
- **Specs cannot substitute for empirical runtime validation:** Several of our trickiest engineering realities were invisible at the specification stage—for instance, PostgreSQL column-level `REVOKE` failing to override table-level `GRANT` (`DEC-LOG-05`), RLS `UPDATE`/`DELETE` silently affecting zero rows rather than throwing `42501` (`DEC-LOG-06`), and Deno Edge Runtime containers lacking npm workspace resolution (`DEC-LOG-04`). Traditional code-first prototyping surfaces platform quirks sooner.

---

## 3. AI Tools Usage

**Performed by:** Lê Văn Vĩ, Nguyễn Anh Khôi | **Reviewed by:** Nguyễn Minh Phú | **Edited by:** Lê Minh Thuận

### 3.1 Tools Used and Key Contributions

All five team members used AI coding agents throughout PA2–PA5 under course academic-integrity guidelines, logging representative prompts, verification steps, and errors in individual AI Usage Reports. Across the team, our primary tools were **Google Antigravity** (Gemini models and Claude Sonnet 4.6), **Pi coding agent** (DeepSeek v4 Pro and DeepSeek Flash), and **GitHub Copilot**.

AI tools contributed across four major areas:
1. **Full-stack feature scaffolding and Figma-to-React translation:** Accelerating the creation of React Reader and Admin interfaces, shared TypeScript domain helpers (`@shelfhelp/shared`), 50 Deno Edge Functions, and 33 PostgreSQL migrations from our Figma prototypes and Spec Kit files.
2. **Cross-artifact consistency and compliance auditing:** Comparing live source files (`src/`) against RUP Use-Case specifications (`UC-01`–`UC-32`) and C4 architecture documents to produce structured discrepancy reports (`Architecture-Implementation-Reconciliation.md`, `PA5-UC-Completeness-Audit.md`).
3. **Deterministic test, seed, and build-tool authoring:** Building `src/scripts/seed-books.mjs` (generating 200 books and 566 copies with valid Mod-10 ISBN-13 checksums and automated collision checks against `TS-08` Vietnamese search fixtures), expanding `pgTAP` regression suites (166 assertions) and Playwright E2E specs, and maintaining the Playwright-based Markdown-to-PDF renderer (`render-pa5-pdfs.mjs`).
4. **Rapid environment and CI root-cause triage:** Diagnosing cryptic failures from raw Docker, PostgreSQL, GoTrue, and GitHub Actions logs—including Windows `winnat` port exclusions, Edge Function bundler paths, and migration conflicts.

### 3.2 Effective Practices

- **Grounding prompts in authoritative repo artifacts:** Prompts that cited exact spec IDs, RUP Use-Case sections, existing migration files, and Figma screenshots consistently produced production-usable code with minimal rework.
- **Using AI as an auditor, not just a generator:** Asking AI to check *already-written* code against specific acceptance criteria uncovered high-impact defects—such as overdue-fine double charging on return, missing `FOR UPDATE` row locks, `App.jsx` bypassing `ResetPasswordPage` during `PASSWORD_RECOVERY` (`BUG-01`), and `rpc_checkout_cart` ignoring selected `duration_days` (`BUG-06`).
- **Enforcing tight human verification loops:** Every AI-assisted change was gated by local `supabase db reset`, `npm run db:test` (`pgTAP`), `npm run verify`, `npm run lint`, `npm run build`, and live browser walkthroughs before committing.

### 3.3 Limitations and Failure Modes Encountered

- **Syntactically plausible SQL and security bugs:** AI repeatedly generated PL/pgSQL that looked correct on inspection but failed under execution or security review—including an 8-value `INSERT` into a 9-column `receipts` statement, missing `SELECT ... FOR UPDATE` concurrency locks, UTC instead of `Asia/Ho_Chi_Minh` due-date truncation, `.select('*')` queries triggering `42501` against revoked `books.embedding`, and omitted `REVOKE EXECUTE ... FROM authenticated` guards on privileged RPCs.
- **Over-scoping and destructive over-eagerness:** Without explicit file boundaries, agents scaffolded screens belonging to teammates' modules, suggested renumbering a migration (`0005_inventory.sql`) that was already applied to the remote Supabase instance, prematurely deleted planned libraries (`react-easy-crop`, `recharts`) from `SHELFHELP_FULLSPEC.md`, and stripped Markdown backticks while cleaning hyperlinks.
- **Visual blindness without screenshots:** Text descriptions of layout bugs often led AI to misdiagnose the wrong DOM element (e.g., mistaking a `0px`-squished `.books-icon-btn` chevron caused by global `App.css` button padding for a row selection checkbox) until developers supplied cropped browser screenshots.
- **Silent edge-case omissions and placeholder leakage:** First-pass outputs frequently missed subtle spec rules (hardcoding `p_limit: 40` instead of 20/page pagination, leaving a fake `"Maya L."` fallback review, mismatching frontend `session.device` against backend `user_agent`, or using React `use*` naming on a plain callback that tripped `oxlint`).
- **Hallucination in meta-documentation:** When asked to summarize session history without explicitly reading transcripts, an early draft of an AI Usage Report fabricated prompt text and model names—reinforcing that AI outputs must always be checked against primary evidence.

---

## 4. SDLC Feedback

**Performed by:** Team HCD | **Reviewed by:** Nguyễn Anh Khôi, Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

Overall, the course's five-PA Scrum structure successfully taught us full-lifecycle engineering—moving from problem framing and specification through architecture, iterative builds, automated testing, and live demonstration. Based on ten weeks of hands-on friction, we offer five constructive suggestions to improve the course SDLC:

### 4.1 Re-sequence Technical Spikes and Wireframes Before Specification Lock-In

- **Observed issue:** PA2 requires a finalized Project Plan and Vision Document, and PA3 requires complete RUP Use-Case Specifications, *before* teams have validated backend infrastructure limits or user-interface complexity in code. Our team experienced two expensive rework waves: migrating from Firebase to Supabase late in PA2 after hitting free-tier cron/query limits, and pruning an over-engineered Admin UI in PA3 only after Figma mockups exposed bloated flows.
- **Suggested improvement:** Introduce a mandatory **1-week Technical Feasibility Spike** at the end of PA1 / start of PA2 (verifying database, auth, storage, and scheduled-job constraints on free tiers) and require **low-fidelity UI wireframes** *before* finalizing Use-Case Diagrams and detailed RUP specifications. Validating technical and UX assumptions first would prevent cascading documentation rewrites.

### 4.2 Consolidate Overlapping Specification Formats

- **Observed issue:** Requiring both **Spec Kit** (`constitution.md` + feature `spec.md`/`plan.md`/`tasks.md`) and traditional **RUP documentation** (Vision Document + 32 detailed `UC` files + C4 architecture docs) forced teams to maintain two parallel sources of truth for the same functional requirements. Every scope cut or policy refinement required updating four to six separate documents and regenerating PDFs, diverting time away from testing and bug fixing.
- **Suggested improvement:** Let Spec Kit feature specifications serve as the single authoritative source for detailed functional requirements and acceptance criteria, while scoping RUP/Vision and C4 documents strictly to high-level product positioning, domain workflows, and architectural trade-offs. Eliminating duplicate prose would sharpen traceability and reduce clerical overhead.

### 4.3 Shift Implementation Earlier to Reduce the PA4–PA5 Compression

- **Observed issue:** Because PA1–PA3 are heavily documentation-oriented—with only a single functional requirement implemented by the end of Week 6 (PA3)—roughly 80–85% of full-stack development, database migrations, external integrations (such as RAG/AI), and end-to-end testing was compressed into the final four weeks (PA4–PA5). This back-loaded schedule amplified branch merge conflicts, migration collisions, and late-sprint scope cuts.
- **Suggested improvement:** Add a lightweight **"Walking Skeleton" deliverable in PA2** (local database setup, CI pipeline, and skeleton auth/deployment) and expand PA3 from 1 FR to 2–3 core vertical slices. Surfacing environment, CI, and schema-migration workflows earlier gives teams two full sprints to iterate smoothly rather than absorbing integration risk right before the final demo.

### 4.4 Relax Mermaid-Only Constraints for Dense C4 Diagrams and Standardize PDF Tooling

- **Observed issue:** While Mermaid worked well for concise workflows and Use-Case Diagrams, its layout engine struggled severely with dense C4 Container and Component diagrams containing many cross-container relationships. Our team spent disproportionate hours splitting diagrams into `part1`/`part2`, reordering declarations to reduce crossing edges, wrapping `.mmd` blocks in `<details>` tags alongside rendered PNGs, and writing a custom 474-line Playwright script (`render-pa5-pdfs.mjs`) just to produce clean, link-verified PDFs.
- **Suggested improvement:** Retain Mermaid for small diagrams (workflows, sequences, simple UC views), but allow diagram-as-code alternatives with stronger automatic routing (such as **D2**, **Structurizr DSL**, or **PlantUML**) for C4 Level 2–3 architecture diagrams. Additionally, providing an official course Markdown-to-PDF conversion template would save every team from engineering ad-hoc export scripts.

### 4.5 Refocus AI Usage Reports on Verification Rather Than Prompt Volume

- **Observed issue:** Compiling detailed narrative AI Usage Reports alongside four meeting minutes per sprint, Jira screenshots, and Git logs created significant administrative load—especially when developers iterate across dozens of short debugging prompts per feature.
- **Suggested improvement:** Replace lengthy prompt logs with a concise, standardized **AI Verification & Defect Log** (e.g., 1 page per member highlighting: *what was delegated, 3–5 concrete places where AI was wrong, and the exact test/evidence proving the student's fix*). This directly assesses engineering ownership and critical review skills with far less busywork.

---

## 5. Individual Contributions

**Performed by:** All Team Members (Self-Authored Reflections) | **Reviewed by:** Team HCD | **Edited by:** Team HCD

### 5.1 Nguyễn Anh Khôi (24125060)

As Scrum Master, Team Leader, and UI/UX Designer, I coordinated sprint ceremonies and Jira planning, designed the Figma prototypes for all Reader and Admin flows, and led the final UI/UX polish across the entire application. On the engineering and documentation side, I authored and reconciled the C4 Architecture and Deployment views (`System-Context`, `Container`, `Component`, `Deployment`), maintained the PA4/PA5 PDF rendering pipeline and scope-cut records, and built the ShelfHelp AI Research Assistant (`UC-17`, `pgvector` HNSW + Google Gemini RAG with multi-key fallback) alongside Reader payment history and late-sprint integration fixes. Through this project, I learned how to balance architectural rigor with pragmatic scope decisions and how to keep multi-level documentation synchronized with a fast-moving codebase. Leading both design and cross-team integration also taught me the importance of validating prototypes early and delegating administrative bottlenecks rather than absorbing them alone.

### 5.2 Lê Văn Vĩ (24125050)

As Product Owner and QA/Tester Lead, I drafted the Project Proposal, Vision Document, Use-Case Diagrams, and PA5 Master Test Plan while implementing the Admin Books & Inventory workspace (`008-inventory`: Catalog, Copies, CSV Import, History, and Write-offs), Reader Book Suggestions (`UC-16`), Admin Acquisitions (`UC-24`/`UC-25`), and Analytics/Reports (`UC-27`), as well as curating realistic Vietnamese and English book seed data. I also coordinated complex branch integration (`milu` into `main`) with remote Supabase migration reconciliation and performed end-to-end manual and automated verification across Reader and Admin workflows. This project taught me how critical strict alignment between database migrations, UI mockups, and RUP specifications is, and why automated suites (`pgTAP`, `oxlint`, `vite build`) must always be complemented by live browser testing. Working intensively with Spec Kit and AI coding agents also trained me to challenge AI assumptions against actual runtime state rather than trusting initial fixes.

### 5.3 Lê Minh Thuận (24125105)

As Project Manager and Developer, I tracked sprint milestones and co-authored the RUP Use-Case Specifications while implementing the Admin Circulation, Handover, Return, Overdue Reminders, Reservation Queues, Financial Ledger, and Student/Audit management workflows (`UC-20`, `UC-21`, `UC-23`, `UC-28`–`UC-31`) across PostgreSQL RPCs, Deno Edge Functions, and React admin screens. In PA5, I also conducted the comprehensive 32-use-case completeness audit (`PA5-UC-Completeness-Audit.md`) that identified and resolved eight critical cross-layer defects (`BUG-01`–`BUG-08`), stabilized the GitHub Actions CI pipeline, and hardened transactional RPCs with `FOR UPDATE` locks and server-authoritative privilege checks. Building financial and physical-lending workflows taught me how subtle database semantics—concurrency locking, Vietnam timezone alignment, fine reconciliation, and RLS enforcement—directly determine system correctness. Pairing AI co-pilots with Spec Kit also showed me that rapid code generation delivers real value only when backed by disciplined regression testing (`pgTAP`) and systematic audits.

### 5.4 Nguyễn Minh Phú (24125103)

As Frontend and Backend Lead, I implemented the end-to-end Spec Kit Authentication module for our PA3 Build 1 demo (`001a-accounts-reader`), built the Reader Catalog, Search, Barcode Scanner, Wishlist, Borrowing Cart, and Atomic Checkout features in PA4 (`002-catalog-search`, `004-cart-checkout`), authored the deterministic 200-book/566-copy seed generator (`SCRUM-81`), and added server-side sign-in lockout protection (`UC-02` / `SCRUM-91`) in PA5. I also co-authored and revised the Software Development Plan (`Project-Plan.md`) and ran line-by-line Use-Case compliance audits (`0014_uc_alignment_fixes.sql`) to resolve pagination, non-member duration cap, and `books.embedding` column-permission issues. Through this work, I learned how to architect transactional Supabase Edge Functions and PostgreSQL RPCs alongside deterministic test-safe seed tooling that preserves automated invariants like Vietnamese diacritic search (`POL-17`). Collaborating across parallel feature branches further strengthened my habits around forward-only migrations, tight scope boundaries when prompting AI agents, and local Docker/CI verification before merging.

### 5.5 Phạm Võ Khang Duy (24125098)

As AI Lead and Developer, I initialized the repository, set up Spec Kit and drafted the initial project `constitution.md`, co-authored the Software Development Plan and RUP Use-Case Specifications (`UC01`–`UC32`), and implemented core Reader lifecycle features covering Loans, Overdue Fines, Renewals, Reviews (`005a`/`006a`), Profile, Membership (`UC-05`), Active Sessions (`UC-32`), and the Notification Center with automated email/notification jobs (`UC-28`). I also debugged end-to-end integration issues connecting Reader fine payment and loan renewal flows with Admin desk return procedures and immutable receipt constraints across migrations `0016`–`0024`. This experience taught me how specification-driven development keeps database constraints, Edge Functions, and UI workflows aligned across a five-person team even as requirements evolve. Iterating through real constraint failures and migration dependencies with GitHub Copilot also taught me to verify business rules independently across both Reader and Admin perspectives rather than accepting the first passing fix as complete.
