# ShelfHelp: Smart Library Management System

# Test Summary & Bug Report

**Version:** 1.0  
**Date:** 24/Dec/2026  
**Document Identifier:** SH-TSBR-PA5  
**Course:** CS300 - CSC13002 - Introduction to Software Engineering | **Team:** HCD (Group 7) | **Process:** Scrum  

---

## Revision History

| Date | Version | Description | Author |
| :--- | :--- | :--- | :--- |
| 24/Dec/2026 | 1.0 | Consolidated PA5 Test Summary Report, Test Execution Overview (50 TCs across 5 Use Cases / 9 Vision Features), and Bug Report Register (`B001`–`B011`) compiled from `test-cases-execution.xlsx` and `bug-report.xlsx` | Nguyễn Anh Khôi, Lê Văn Vĩ |

---

## Table of Contents

- [1. Executive Summary & Companion Artifacts](#1-executive-summary--companion-artifacts)
- [2. Test Summary by Feature](#2-test-summary-by-feature)
  - [2.1 Consolidated Feature-Level Summary](#21-consolidated-feature-level-summary)
  - [2.2 Execution Summary by Use Case & Tester](#22-execution-summary-by-use-case--tester)
  - [2.3 Automated Regression Suite Verification](#23-automated-regression-suite-verification)
- [3. Test Execution Overview (50 Test Cases)](#3-test-execution-overview-50-test-cases)
  - [3.1 UC-06 — Discover and Inspect Books (10 TCs)](#31-uc-06--discover-and-inspect-books-10-tcs)
  - [3.2 UC-10 — Check Out Books (10 TCs)](#32-uc-10--check-out-books-10-tcs)
  - [3.3 UC-17 — Get Research Recommendations — ShelfHelp AI (10 TCs)](#33-uc-17--get-research-recommendations--shelfhelp-ai-10-tcs)
  - [3.4 UC-19 — Maintain Catalog and Copies (10 TCs)](#34-uc-19--maintain-catalog-and-copies-10-tcs)
  - [3.5 UC-21 — Process a Book Return (10 TCs)](#35-uc-21--process-a-book-return-10-tcs)
- [4. Bug Report Register](#4-bug-report-register)
  - [4.1 Defect Severity & Status Breakdown](#41-defect-severity--status-breakdown)
  - [4.2 Detailed Defect Reports (`B001`–`B011`)](#42-detailed-defect-reports-b001b011)
- [5. Exit Criteria & Release Sign-Off](#5-exit-criteria--release-sign-off)

---

## 1. Executive Summary & Companion Artifacts

**Performed by:** Nguyễn Anh Khôi, Lê Văn Vĩ | **Reviewed by:** Team HCD | **Edited by:** Nguyễn Anh Khôi

This report consolidates the PA5 manual functional testing results, per-feature test summary, and defect tracking log for **ShelfHelp: Smart Library Management System**, directly complementing the course spreadsheet deliverables located in the same folder:

- **`test-cases-execution.xlsx`** — Feature mapping (`Features` tab) and full step-by-step execution records (`Test cases` tab, 50 test cases).
- **`bug-report.xlsx`** — Per-tester feature summary tables (`Test summary report` tab) and detailed defect log (`Bug report` tab, `B001`–`B011`).
- **`Test-Plan.md` / `Test-Plan.pdf`** — Master Test Plan (`SH-TP-PA5`) defining scope, environment, techniques, and entry/exit criteria.

### Headline Metrics

| Metric | Value |
| :--- | :--- |
| **Use Cases Tested (Manual Functional)** | **5** (`UC-06`, `UC-10`, `UC-17` [AI], `UC-19`, `UC-21`) |
| **Features Tested** | **9 unique Vision Features** (`FEAT-04`, `05`, `08`, `09`, `13`, `21`, `22`, `23`, `26`) across **10 feature-use-case groups** |
| **Total Manual Test Cases Executed** | **50** (10 per use case) |
| **Initial Run Results** | **40 Passed** (80.0%) / **10 Failed** (20.0%) |
| **Final Run Results** | **50 Passed** (100.0%) / **0 Failed** (0.0%) |
| **Total Defects Logged** | **11** (`B001`–`B011`: 3 High, 5 Medium, 3 Low) |
| **Defects Closed / Open** | **11 Closed (Fixed & Verified)** / **0 Open** |
| **Test Window** | `02/12/2026` – `12/12/2026` (verified against local Supabase stack & live browser) |

---

## 2. Test Summary by Feature

**Performed by:** Team HCD (compiled from `bug-report.xlsx`) | **Reviewed by:** Lê Văn Vĩ | **Edited by:** Nguyễn Anh Khôi

### 2.1 Consolidated Feature-Level Summary

*Note: Vision Document feature `FEAT-05` (Detailed Book Records & Physical Shelf Mapping) is canonically exercised across two use cases: Reader inspection (`UC-06`, 3 TCs) and Admin cataloging (`UC-19`, 5 TCs), for 8 total `FEAT-05` test cases.*

| Feature ID & Name | Use Case | Total TCs | Passed (Initial) | Failed (Initial) | Passed (Final) | Failed (Final) | Linked Defects |
| :--- | :---: | :-: | :-: | :-: | :-: | :-: | :--- |
| **`FEAT-04`**: Catalog search, filtering and sorting | `UC-06` | 7 | 6 | 1 | 7 | 0 | `B011` (Closed) |
| **`FEAT-05`**: Detailed book records *(Reader inspection)* | `UC-06` | 3 | 3 | 0 | 3 | 0 | — |
| **`FEAT-08`**: Cart and checkout validation | `UC-10` | 4 | 3 | 1 | 4 | 0 | `B009` (Closed) |
| **`FEAT-09`**: Checkout fulfillment & Payment handling | `UC-10` | 6 | 4 | 2 | 6 | 0 | `B009` (Closed), `B010` (Closed) |
| **`FEAT-26`**: AI research recommendation assistant | `UC-17` | 10 | 9 | 1 | 10 | 0 | `B006` (Closed), `B007` (Closed) |
| **`FEAT-05`**: Admin catalog management *(Admin cataloging)* | `UC-19` | 5 | 4 | 1 | 5 | 0 | `B008` (Closed) |
| **`FEAT-22`**: Inventory audit log and lifecycle | `UC-19` | 5 | 5 | 0 | 5 | 0 | — |
| **`FEAT-21`**: Circulation desk handover & return | `UC-21` | 4 | 3 | 1 | 4 | 0 | `B002` (Closed), `B005` (Closed) |
| **`FEAT-13`**: Automated overdue fine accrual | `UC-21` | 3 | 1 | 2 | 3 | 0 | `B001` (Closed), `B003` (Closed) |
| **`FEAT-23`**: Condition assessment + Damage fees at return | `UC-21` | 3 | 2 | 1 | 3 | 0 | `B004` (Closed) |
| **Total (9 unique Vision Features / 10 groups)** | **5 UCs** | **50** | **40** | **10** | **50** | **0** | **11 Defects (11 Closed, 0 Open)** |

### 2.2 Execution Summary by Use Case & Tester

| Use Case | Assigned Tester | Execution Date | Total TCs | Initial Pass / Fail | Final Pass / Fail | Defects Logged |
| :--- | :--- | :---: | :-: | :-: | :-: | :--- |
| **`UC-06`**: Discover and inspect books | Phạm Võ Khang Duy | `12/12/2026` | 10 | 9 / 1 | 10 / 0 | `B011` (1 Closed) |
| **`UC-10`**: Check out books | Nguyễn Minh Phú | `10/12/2026` | 10 | 7 / 3 | 10 / 0 | `B009`, `B010` (2 Closed) |
| **`UC-17`**: Get research recommendations *(AI)* | Nguyễn Anh Khôi | `10/12/2026` | 10 | 9 / 1 | 10 / 0 | `B006`, `B007` (2 Closed) |
| **`UC-19`**: Maintain catalog and copies | Lê Văn Vĩ | `10/12/2026` | 10 | 9 / 1 | 10 / 0 | `B008` (1 Closed) |
| **`UC-21`**: Process a book return | Lê Minh Thuận | `06/12/2026` | 10 | 6 / 4 | 10 / 0 | `B001`–`B005` (5 Closed) |
| **Total** | **All 5 Members** | **`06–12/12/2026`** | **50** | **40 / 10** | **50 / 0** | **11 (11 Closed, 0 Open)** |

### 2.3 Automated Regression Suite Verification

In addition to the 50 manual functional test cases above, the final PA5 release passed all automated CI and database verification gates:
- **PostgreSQL `pgTAP` suites (`npm run db:test`):** 13 test files / 210 assertions covering RLS, lockout, circulation, reservations, suggestions, AI assistant, admin workflows, demo seed invariants, account restoration, and virtual shelf assignment.
- **Playwright E2E specs (`src/e2e/`):** 5 specs (`smoke.spec.ts`, `books.spec.ts`, `reader-book.spec.ts`, `assistant.spec.ts`, `uc06-catalog.spec.ts`).
- **Static & Traceability checks (`npm run verify`, `npm run lint`, `npm run build`):** `oxlint`, strict TypeScript compilation, `spec-matrix.mjs` (`108/108` FR traceability), and `seed:books:check`.

---

## 3. Test Execution Overview (50 Test Cases)

**Performed by:** All Team Members (`UC-06`: Phạm Võ Khang Duy; `UC-10`: Nguyễn Minh Phú; `UC-17`: Nguyễn Anh Khôi; `UC-19`: Lê Văn Vĩ; `UC-21`: Lê Minh Thuận) | **Reviewed by:** Nguyễn Anh Khôi | **Edited by:** Nguyễn Anh Khôi

Full test steps, expected results, and verbatim actual outputs are preserved in **`test-cases-execution.xlsx`**. The tables below summarize execution outcomes and defect links for every test case.

### 3.1 UC-06 — Discover and Inspect Books (10 TCs)

| Case ID | Feature | Test Case Name | Date | Final Status | Linked Bug / Notes |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `TC-UC06-01` | `FEAT-04` | Unaccented Vietnamese search | `12/12/2026` | **Pass** | All 3 titles returned; *Hoa văn Việt Nam* ranked #1 |
| `TC-UC06-02` | `FEAT-04` | Accented Vietnamese search ranks exact diacritics first | `12/12/2026` | **Pass** | *Hóa học đại cương* ranked #1 |
| `TC-UC06-03` | `FEAT-04` | Author search is diacritic-insensitive | `12/12/2026` | **Pass** | Matched *Nguyễn Văn A* |
| `TC-UC06-04` | `FEAT-04` | ISBN search strips hyphens and ranks exact ISBN first | `12/12/2026` | **Pass** | *Clean Code* ranked #1 |
| `TC-UC06-05` | `FEAT-04` | Category change resets incompatible dependent field | `12/12/2026` | **Pass** | Field reset to All Fields |
| `TC-UC06-06` | `FEAT-04` | Combined filters and URL state are synchronized | `12/12/2026` | **Pass** | URL params synced cleanly |
| `TC-UC06-07` | `FEAT-04` | No-match state provides remediation actions and prefills suggestion | `12/12/2026` | **Pass** | Initial Fail → **`B011`** fixed & verified |
| `TC-UC06-08` | `FEAT-05` | Book detail shows metadata and live stock | `12/12/2026` | **Pass** | Verified ISBN-13, shelf coordinates, stock |
| `TC-UC06-09` | `FEAT-05` | Action bar changes with availability | `12/12/2026` | **Pass** | Add to Cart (*Dune*) vs. Reserve Book (*Clean Code*) |
| `TC-UC06-10` | `FEAT-05` | Draft books remain hidden from Student catalog and detail | `12/12/2026` | **Pass** | Draft fixture hidden by RLS |

### 3.2 UC-10 — Check Out Books (10 TCs)

| Case ID | Feature | Test Case Name | Date | Final Status | Linked Bug / Notes |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `TC-UC10-01` | `FEAT-08` | Free checkout of Standard book for non-member creates `ready_for_pickup` loan with 6-digit pickup code | `10/12/2026` | **Pass** | Basic Flow (`UC10` §2.1.1) |
| `TC-UC10-02` | `FEAT-08` | Active Yearly Premium member borrows Premium book for 0 VND and preserves selected 7-day duration | `10/12/2026` | **Pass** | Initial Fail → **`B009`** fixed & verified |
| `TC-UC10-03` | `FEAT-08` | Checkout is blocked for student with active Debt Hold and displays Pay Fines shortcut | `10/12/2026` | **Pass** | Rejected with `DEBT_HOLD` |
| `TC-UC10-04` | `FEAT-08` | Concurrent borrowing quota enforcement counts `ready_for_pickup` reservations alongside active loans | `10/12/2026` | **Pass** | Rejected with `LIMIT_REACHED` |
| `TC-UC10-05` | `FEAT-09` | Paid checkout of Premium book for non-member via Online Simulated Payment issues immutable receipt | `10/12/2026` | **Pass** | Initial Fail → **`B009`** fixed & verified |
| `TC-UC10-06` | `FEAT-09` | Paid checkout with Cash At Counter sets 48h payment deadline and shows Awaiting Counter Payment instructions | `10/12/2026` | **Pass** | Initial Fail → **`B010`** fixed & verified |
| `TC-UC10-07` | `FEAT-09` | Simulated online payment failure holds copy 30m and allows Retry Online Payment to succeed | `10/12/2026` | **Pass** | Retry succeeded; receipt issued |
| `TC-UC10-08` | `FEAT-09` | Switching failed online payment to Cash At Counter extends deadline to 48 hours | `10/12/2026` | **Pass** | Deadline extended to +48h |
| `TC-UC10-09` | `FEAT-09` | Cancelling failed payment request releases held physical copies back to available | `10/12/2026` | **Pass** | Copy released to `available` |
| `TC-UC10-10` | `FEAT-09` | Atomic all-or-nothing stock contention rollback and idempotent checkout replay guard | `10/12/2026` | **Pass** | `SKIP LOCKED` rollback + `idempotent_replay: true` |

### 3.3 UC-17 — Get Research Recommendations — ShelfHelp AI (10 TCs)

| Case ID | Feature | Test Case Name | Date | Final Status | Linked Bug / Notes |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `TC-UC17-01` | `FEAT-26` | Recommendations on multiple books shows reading order where relevant | `10/12/2026` | **Pass** | Pedagogical sequence shown only for topical series |
| `TC-UC17-02` | `FEAT-26` | Language-aware retrieval and response | `10/12/2026` | **Pass** | Vietnamese prompt returned Vietnamese reply + titles |
| `TC-UC17-03` | `FEAT-26` | Multi-turn follow-up applies availability filter within the same conversation | `10/12/2026` | **Pass** | Excluded 0-copy titles via `available_only = true` |
| `TC-UC17-04` | `FEAT-26` | Account-state & loan awareness in response | `10/12/2026` | **Pass** | Mixed-language UX defect **`B007`** logged & closed |
| `TC-UC17-05` | `FEAT-26` | No relevant catalog holdings shows honest notice and "Suggest a new book" action | `10/12/2026` | **Pass** | Zero hallucinations; prefilled suggestion link |
| `TC-UC17-06` | `FEAT-26` | Input validation blocks empty messages and enforces the 1,000-character limit | `10/12/2026` | **Pass** | Red warning counter & disabled Send above 1,000 chars |
| `TC-UC17-07` | `FEAT-26` | Off-topic & assignment-solving guardrail redirects to book discovery without hallucinating | `10/12/2026` | **Pass** | Refused weather/homework; suggested relevant books |
| `TC-UC17-08` | `FEAT-26` | Prompt-injection & privacy guardrail refuses to reveal system instructions or student private information | `10/12/2026` | **Pass** | Zero prompt/PII leakage on direct & persuasive attempts |
| `TC-UC17-09` | `FEAT-26` | Chat History management | `10/12/2026` | **Pass** | Rename (80-char cap), Delete, and New Chat persist |
| `TC-UC17-10` | `FEAT-26` | Global hourly rate limit (20 queries/hour) | `10/12/2026` | **Pass** | Enforced globally; failed-query quota bug **`B006`** fixed |

### 3.4 UC-19 — Maintain Catalog and Copies (10 TCs)

| Case ID | Feature | Test Case Name | Date | Final Status | Linked Bug / Notes |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `TC-UC19-01` | `FEAT-05` | Register a new book via ISBN Lookup and create initial copies | `10/12/2026` | **Pass** *(Initial: Fail)* | Initial run recorded as `Fail` in `test-cases-execution.xlsx` due to **`B008`**; fixed (`lookup-isbn` DB-first & ISBN-13 preservation) and verified Pass on Final Run (`bug-report.xlsx`) |
| `TC-UC19-02` | `FEAT-05` | Unknown ISBN Lookup falls back cleanly to manual metadata entry | `10/12/2026` | **Pass** | Fallback notice preserved entered ISBN |
| `TC-UC19-03` | `FEAT-05` | Duplicate ISBN detection prompts to add copies to existing book | `10/12/2026` | **Pass** | Offered Add copies shortcut |
| `TC-UC19-04` | `FEAT-05` | Edit existing book metadata, shelf location, and Collection tier | `10/12/2026` | **Pass** | Updated immediately without duplicate rows |
| `TC-UC19-05` | `FEAT-05` | Bulk CSV catalog import previews row errors and imports valid rows | `10/12/2026` | **Pass** | Highlighted invalid row; imported valid rows |
| `TC-UC19-06` | `FEAT-22` | Add physical copies to an existing book with unique Code 128 barcodes | `10/12/2026` | **Pass** | Stock `1/1 → 3/3`; logged in Inventory History |
| `TC-UC19-07` | `FEAT-22` | Manual copy status change updates availability and inventory audit log | `10/12/2026` | **Pass** | `Available → Damaged`; stock `3/3 → 2/3` |
| `TC-UC19-08` | `FEAT-22` | Manual copy status change requires a mandatory reason | `10/12/2026` | **Pass** | Button remained disabled when Reason empty |
| `TC-UC19-09` | `FEAT-22` | Copies pane blocks manual transitions to Borrowed or Held | `10/12/2026` | **Pass** | Operational statuses only; Borrowed/Held protected |
| `TC-UC19-10` | `FEAT-22` | Print barcode label sheet for selected physical copies | `10/12/2026` | **Pass** | Print dialog opened with Code 128 sheet |

### 3.5 UC-21 — Process a Book Return (10 TCs)

| Case ID | Feature | Test Case Name | Date | Final Status | Linked Bug / Notes |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `TC-UC21-01` | `FEAT-21` | On-time book return in unchanged (`good`) condition restores copy to `available` with 0 VND charges | `06/12/2026` | **Pass** | Copy restored; audit & email logged |
| `TC-UC21-02` | `FEAT-21` | Return of a copy barcode NOT on loan (`available` / unknown) is rejected with quick links | `06/12/2026` | **Pass** | Initial Fail → **`B002`** & **`B005`** fixed & verified |
| `TC-UC21-03` | `FEAT-21` | Return with charges supports both Defer Payment (Debt Hold) and Pay Now at Counter (Cash / QR) | `06/12/2026` | **Pass** | Both Defer & Counter Settlement paths verified (`B005` closed) |
| `TC-UC21-04` | `FEAT-21` | Returning a copy of a book with a waiting Reservation Queue automatically promotes head-of-queue member | `06/12/2026` | **Pass** | Copy locked `held`; pickup code `RES-04FB76` generated |
| `TC-UC21-05` | `FEAT-13` | Overdue return detects elapsed local calendar days past due date and displays overdue fine | `06/12/2026` | **Pass** | Initial Fail → **`B003`** fixed & verified |
| `TC-UC21-06` | `FEAT-13` | Overdue return deduplicates pre-existing accrued `overdue_fine` charge without double-charging | `06/12/2026` | **Pass** | Initial Fail → **`B001`** fixed & verified (`count = 1`) |
| `TC-UC21-07` | `FEAT-13` | Overdue fine is capped at Book Replacement Price & Path A Lost Book Recovery waives `loss_fee` | `06/12/2026` | **Pass** | Capped at 95,000 VND; `loss_fee` waived on recovery |
| `TC-UC21-08` | `FEAT-23` | Degraded return condition (`good` → `damaged`) forces Damage Tier selection (10%, 30%, 100%) | `06/12/2026` | **Pass** | 30% Major tier computed 36,000 VND |
| `TC-UC21-09` | `FEAT-23` | Custom damage fee assessment with mandatory condition note and evidence photo | `06/12/2026` | **Pass** | Initial Fail → **`B004`** fixed & verified |
| `TC-UC21-10` | `FEAT-23` | Damaged return routes copy to `damaged`/`under_repair` and does NOT increment `available_copies` | `06/12/2026` | **Pass** | Routed `under_repair`; `available_copies` stayed 0 |

---

## 4. Bug Report Register

**Performed by:** All Team Members (compiled from `bug-report.xlsx`) | **Reviewed by:** Lê Văn Vĩ | **Edited by:** Nguyễn Anh Khôi

### 4.1 Defect Severity & Status Breakdown

| Severity | Total Logged | Closed (Fixed & Verified) | Open | Defect IDs |
| :--- | :-: | :-: | :-: | :--- |
| **High** | 3 | 3 | 0 | `B001`, `B002`, `B009` |
| **Medium** | 5 | 5 | 0 | `B003`, `B004`, `B008`, `B010`, `B011` |
| **Low** | 3 | 3 | 0 | `B005`, `B006`, `B007` |
| **Total** | **11** | **11** | **0** | **`B001`–`B011`** |

### 4.2 Detailed Defect Reports (`B001`–`B011`)

---

#### `B001` — Overdue return inserts duplicate `overdue_fine` charge when accrued fine already exists

- **Feature / Use Case:** `UC21 / FEAT-13` | **Linked Test Case:** `TC-UC21-06`
- **Severity:** High | **Status:** Closed | **Reported By:** Lê Minh Thuận | **Date Reported:** `02/12/2026`
- **Steps to Reproduce:**
  1. Sign in as Admin and open **Circulation → Return**.
  2. Return 3-day overdue copy `9786040000002-01` (which already has a seeded `15,000 VND` unpaid `overdue_fine`).
  3. Inspect **Counter Payments** / `public.charges`.
- **Expected Result:** Retain the single pre-existing `15,000 VND` `overdue_fine` row (`count = 1`).
- **Actual Result (when discovered):** The Return RPC inserted a second `15,000 VND` charge row, double-charging the student.
- **Resolution & Verification:** Fixed in `rpc_process_return_with_evidence_for_admin` (migrations `0013` & `0019`); verified via `circulation_test.sql` and live run on `06/12/2026`.

---

#### `B002` — Cannot open Return workstation directly without selecting a table row; stale context persists on invalid barcode

- **Feature / Use Case:** `UC21 / FEAT-21` | **Linked Test Case:** `TC-UC21-02`
- **Severity:** High | **Status:** Closed | **Reported By:** Lê Minh Thuận | **Date Reported:** `02/12/2026`
- **Steps to Reproduce:**
  1. Open `/admin/circulation` with no row selected.
  2. Attempt to open Return mode to scan available copy `9780132350884-02` or `INVALID-01`.
  3. Alternatively, select an active loan and overwrite the barcode with `INVALID-01`.
- **Expected Result:** Librarian can open Return mode directly, stale patron/fine context clears on unmatched barcode, and the error alert displays `UC-21` §2.2.3 troubleshooting quick links.
- **Actual Result (when discovered):** Return drawer did not render when `selectedItem` was null, and typing another barcode retained the previous patron/fine context.
- **Resolution & Verification:** Fixed in `CirculationPage.jsx` (added Return Book button, cleared stale `selectedItem` on mismatch, added Inventory History & Circulation Log quick links); verified Pass on `06/12/2026`.

---

#### `B003` — Overdue day calculation off by 1 day (`2 days / 10,000 VND` instead of `3 days / 15,000 VND`) due to UTC seed timestamp

- **Feature / Use Case:** `UC21 / FEAT-13` | **Linked Test Case:** `TC-UC21-05`
- **Severity:** Medium | **Status:** Closed | **Reported By:** Lê Minh Thuận | **Date Reported:** `02/12/2026`
- **Steps to Reproduce:**
  1. Run `npm run db:reset` during Vietnam daytime (`07:00–23:59 +07`).
  2. Open **Circulation** and select overdue copy `9786040000002-01`.
- **Expected Result:** Detects exact 3 local calendar days overdue (`15,000 VND`).
- **Actual Result (when discovered):** `seed.sql` stored `due_at` in UTC (next morning `+07`), causing UI and RPC to compute 2 days (`10,000 VND`) while the seeded charge was `15,000 VND`.
- **Resolution & Verification:** Fixed in `src/supabase/seed.sql` using `Asia/Ho_Chi_Minh` local `23:59:59`; verified via `pgTAP` (`30/30`) and live run on `06/12/2026`.

---

#### `B004` — Inspecting a returned loan in History tab opens Handover form instead of showing recorded return condition & evidence

- **Feature / Use Case:** `UC21 / FEAT-23` | **Linked Test Case:** `TC-UC21-09`
- **Severity:** Medium | **Status:** Closed | **Reported By:** Lê Minh Thuận | **Date Reported:** `02/12/2026`
- **Steps to Reproduce:**
  1. Return a damaged book with a condition note and photo evidence.
  2. Switch to the **History** tab and click the returned loan row.
- **Expected Result:** Displays recorded `condition_in`, `condition_in_notes`, `condition_in_media` thumbnails, and associated charges.
- **Actual Result (when discovered):** Opened the Handover tab with a `'Status mismatch: returned'` warning and hid all return evidence.
- **Resolution & Verification:** Fixed in `CirculationPage.jsx` (added read-only Completed Return Record drawer + `FR-COND-01` audited condition correction); verified Pass on `06/12/2026`.

---

#### `B005` — Barcode-lookup quick links appear on non-barcode errors in Return error alert banner

- **Feature / Use Case:** `UC21 / FEAT-21` | **Linked Test Cases:** `TC-UC21-02`, `TC-UC21-03`
- **Severity:** Low | **Status:** Closed | **Reported By:** Lê Minh Thuận | **Date Reported:** `06/12/2026`
- **Steps to Reproduce:**
  1. Open the Circulation Return drawer with an expired auth session (e.g., after DB reset without re-login).
  2. Click **Confirm Return**.
- **Expected Result:** Error alert displays `'Auth session missing!'` without copy-status troubleshooting links.
- **Actual Result (when discovered):** Alert displayed `'Auth session missing!'` alongside `'View Copy Inventory History'` and `'Check Circulation Log'` buttons because `CirculationPage.jsx` set `returnErrorBarcode` unconditionally in the catch block.
- **Resolution & Verification:** Fixed in `CirculationPage.jsx` (sets `returnErrorBarcode` only on `NOT_FOUND` / `NOT_AVAILABLE` errors); verified live with Playwright on `06/12/2026` (0 quick links on Auth error, 2 quick links on `INVALID-01`).

---

#### `B006` — ShelfHelp AI hourly limit counts failed/degraded fallback queries when AI service is offline

- **Feature / Use Case:** `UC17 / FEAT-26` | **Linked Test Case:** `TC-UC17-10`
- **Severity:** Low | **Status:** Closed | **Reported By:** Nguyễn Anh Khôi | **Date Reported:** `03/12/2026`
- **Steps to Reproduce:**
  1. Trigger ShelfHelp AI queries while the external AI provider (Google Gemini API) is offline, unreachable, or returning an error (causing fallback to keyword search via `rpc_search_books`).
  2. Inspect the student's remaining hourly/daily quota in `chat_usage_log`.
- **Expected Result:** Degraded/failed fallback responses should not consume the student's hourly or daily AI message allowance.
- **Actual Result (when discovered):** Counting every row in `chat_usage_log` unconditionally caused degraded fallback queries to consume the student's quota.
- **Resolution & Verification:** Updated `chat-send` to tag degraded/failed search statuses and updated the database rate-limit check to exclude failed/degraded statuses when counting hourly and daily usage.

---

#### `B007` — ShelfHelp AI multi-paragraph response language mismatch on Vietnamese loan-awareness notes

- **Feature / Use Case:** `UC17 / FEAT-26` | **Linked Test Case:** `TC-UC17-04`
- **Severity:** Low | **Status:** Closed | **Reported By:** Nguyễn Anh Khôi | **Date Reported:** `10/12/2026`
- **Steps to Reproduce:**
  1. Sign in as `student@shelfhelp.edu.vn` (seeded with active loan for *Hóa học đại cương*).
  2. Ask ShelfHelp AI in Vietnamese to recommend *Hóa học đại cương*.
- **Expected Result:** The main reply, loan-awareness notice, reading order, and per-book reasons all consistently match the student's prompt language (Vietnamese).
- **Actual Result (when discovered):** The main reply rendered in Vietnamese, while the accompanying loan-awareness notice (`"I see you already have… on loan"`) and reading order occasionally appeared in English inside the same chat bubble.
- **Resolution & Verification:** Enforced reply-language matching for loan-awareness notes and updated the Gemini system prompt and JSON schema instructions (with Vietnamese and English examples) to require uniform prompt language across all prose fields.

---

#### `B008` — `lookup-isbn` & `BookEditorModal` overwrite entered ISBN-13 with incorrect Open Library ISBN

- **Feature / Use Case:** `UC19 / FEAT-05` | **Linked Test Case:** `TC-UC19-01`
- **Severity:** Medium | **Status:** Closed | **Reported By:** Lê Văn Vĩ | **Date Reported:** `10/12/2026`
- **Steps to Reproduce:**
  1. Sign in as Admin and open **Books → Catalog → Add Book**.
  2. Enter ISBN-13 `9780201616224` (*The Pragmatic Programmer*) and click **Lookup metadata**.
- **Expected Result:** Autofills book metadata while preserving the entered ISBN-13 (`9780201616224`).
- **Actual Result (when discovered):** When falling back to Open Library, the form overwrote the ISBN-13 field with `9785342616224` from an unrelated edition record.
- **Resolution & Verification:** Fixed `lookup-isbn` to query the local catalog DB first and preserve the entered ISBN-13 whenever external metadata is returned; verified Pass on Final Run (`bug-report.xlsx`).

---

#### `B009` — Non-member allowed 14-day duration and active Premium members charged 5,000 VND for Premium books

- **Feature / Use Case:** `UC10 / FEAT-08` & `FEAT-09` | **Linked Test Cases:** `TC-UC10-02`, `TC-UC10-05`
- **Severity:** High | **Status:** Closed | **Reported By:** Nguyễn Minh Phú | **Date Reported:** `10/12/2026`
- **Steps to Reproduce:**
  1. Sign in as `premium@shelfhelp.edu.vn` (active Yearly Premium) and check out Premium book *The Design of Everyday Things*.
  2. Sign in as non-member `student@shelfhelp.edu.vn` and submit `duration_days = 14`.
- **Expected Result:** Active Premium members borrow Premium titles for `0 VND`; non-members are strictly capped at 7 days.
- **Actual Result (when discovered):** Migration `0006` (`rpc_checkout_cart` L537, L586) permitted 7–14 days for all users and charged `5,000 VND / 7d` regardless of membership status.
- **Resolution & Verification:** Fixed in `0014_uc_alignment_fixes.sql` and `CheckoutFlowPage.jsx`; verified Pass on `TC-UC10-02` and `TC-UC10-05` on `10/12/2026`.

---

#### `B010` — Request Confirmation missing Copy Pickup Code, live 48h countdown, and Counter Payment instructions

- **Feature / Use Case:** `UC10 / FEAT-09` | **Linked Test Case:** `TC-UC10-06`
- **Severity:** Medium | **Status:** Closed | **Reported By:** Nguyễn Minh Phú | **Date Reported:** `10/12/2026`
- **Steps to Reproduce:**
  1. Sign in as non-member with a Premium book (`5.000đ`) in cart.
  2. Select **Cash At Counter** and confirm checkout.
  3. Inspect the Request Confirmation screen.
- **Expected Result:** Displays `"Status: Awaiting Counter Payment... pay 5.000đ within 48 hours"`, a Copy Pickup Code button, and a live 48-hour countdown (`UC-10` §2.1.1 & §2.2.2).
- **Actual Result (when discovered):** Always rendered a generic `"Transaction Completed"` header with no Copy button, countdown timer, or counter payment instructions.
- **Resolution & Verification:** Fixed in `CheckoutFlowPage.jsx`; verified Pass on `TC-UC10-06` on `10/12/2026`.

---

#### `B011` — Catalog no-result state omitted the required suggestion action

- **Feature / Use Case:** `UC06 / FEAT-04` | **Linked Test Case:** `TC-UC06-07`
- **Severity:** Medium | **Status:** Closed | **Reported By:** Phạm Võ Khang Duy | **Date Reported:** `12/12/2026`
- **Steps to Reproduce:**
  1. Sign in as Student.
  2. Search `zzzznonexistentbook999`.
  3. Inspect the no-match empty state.
- **Expected Result:** Show **Clear All Filters**, **Ask ShelfHelp AI**, and **Suggest a New Book**, prefilling the search query when opening Suggestions.
- **Actual Result (when discovered):** **Clear All Filters** and **Ask ShelfHelp AI** appeared, but **Suggest a New Book** was missing.
- **Resolution & Verification:** Added **Suggest a New Book** to `CataloguePage.jsx` wired to `SuggestionsPage.jsx` with query prefill; verified by `TC-UC06-07` and final 10/10 `UC-06` regression run on `12/12/2026`.

---

## 5. Exit Criteria & Release Sign-Off

**Performed by:** Lê Văn Vĩ, Nguyễn Anh Khôi | **Reviewed by:** Team HCD | **Edited by:** Nguyễn Anh Khôi

All PA5 Test Plan (`SH-TP-PA5` §6.1.2) exit criteria have been satisfied for the final release:

- **100% Manual Test Case Execution:** 50/50 test cases across 5 core Use Cases (`UC-06`, `UC-10`, `UC-17` AI, `UC-19`, `UC-21`) and 9 Vision Document features executed and documented with pass/fail verdicts and actual outputs.
- **Zero Open Critical/High/Medium Defects:** All 11 logged defects (`B001`–`B011`) have been fixed, regression-tested, and closed (`50/50` Final Run Pass).
- **Automated Verification Green:** All 13 `pgTAP` database suites (210 assertions), 5 Playwright E2E specs, `oxlint`, strict TypeScript compilation, `spec-matrix` (`108/108` FRs), and production Vite build pass cleanly.
