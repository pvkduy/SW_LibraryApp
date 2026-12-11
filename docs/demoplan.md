# ShelfHelp — Demo Plan
---

## 1. Exhaustive User-Facing Feature List (By Side)

### A. Shared / Cross-Mode (Both Reader & Admin)

| Feature | Priority | Screen | What It Does |
| :--- | :---: | :--- | :--- |
| **Role-Based Sign-In, Lockout & Sign-Out** | **Key** | Login | Sign in with email or Student ID, automatic routing into Reader or Admin mode, temporary lockout after repeated failed attempts, and "Keep me signed in" option. |
| **Password Recovery** | Supporting | Forgot Password / Reset Password | Request a password reset email and set a new password. |
| **Personal Profile, Password & Avatar Editor** | Supporting | Reader: Profile / Admin: Staff Profile | Update personal contact info, change password, and upload/crop a profile photo. |
| **Active Session Management** | Supporting | Profile → Active Sessions | View all signed-in devices ("This device" badge, browser/location) and remotely sign out one or all other devices. |
| **Notification Center & Bell** | Supporting | Top Bar Bell / Notifications | Live unread notification badge, quick preview dropdown, full inbox with All/Unread filters, and mark read / mark all read. |

---

### B. Reader Side (Student Mode)

| Feature | Priority | Screen | What It Does |
| :--- | :---: | :--- | :--- |
| **Student Self-Registration & Email Verification** | Supporting | Register / Verify Email | Create a student account using university email and Student ID, then verify via email OTP before accessing the app. |
| **Catalog Discovery, Search, Filter & Sort** | **Key** | Discover | Search books in Vietnamese or English (accent-insensitive) by title, author, ISBN, or keyword; browse "Popular This Week"; filter by category, year, language, and Standard/Premium; sort results. |
| **Book Detail & Physical Shelf Location** | **Key** | Book Detail | View book synopsis, details, peer ratings/reviews, live copy availability, and exact shelf coordinates (Area, Genre, Shelf, Tier). |
| **Mobile ISBN Barcode Scanner** | **Key** | Discover → Scan ISBN | Scan a physical book's ISBN barcode with the camera (or type it manually) to open its record immediately—or suggest the book if it's not in the catalog. |
| **ShelfHelp AI Research Assistant** | **Key** | Discover → AI Assistant | Chat in natural language about a research topic to get book recommendations from the library catalog with a suggested reading order, live availability cards, one-click Add to Cart / Reserve, and saved chat history (new, rename, delete). |
| **Multi-Item Borrowing Cart** | **Key** | Top Bar Cart → Checkout | Add multiple books to a borrowing cart, pick a loan duration per book, see borrowing limit checks, and review itemized fees before submitting. |
| **Checkout & Payment Flow** | **Key** | Checkout | Check out free books immediately for a 48-hour pickup code/QR, or pay for fee-bearing books online (30-min window) or at the library counter (48-hour window). |
| **My Loans Dashboard** | **Key** | My Loans (Active / History) | Track ongoing and past loans (`Awaiting Payment`, `Ready for Pickup`, `Borrowed`, `Overdue`, `Returned`, `Lost`), pickup QR/countdowns, due dates, and accrued late fines with fine caps. |
| **Online Loan Renewal** | **Key** | My Loans → Active | Extend a borrowed book's due date online (free within tier limits, or paid renewal for non-member Premium books) when the book isn't overdue or reserved by someone else. |
| **Fines Ledger & Online Charge Payment** | **Key** | My Loans → Fines / Fine Checkout | View unpaid and paid charges (overdue, damage, replacement fees) and pay them online. |
| **Payment History & Downloadable Receipts** | Supporting | My Loans → Payment History | View past receipts and transactions, check pickup QR codes, and save receipts as PNG images. |
| **Membership Plans & Tier Perks** | **Key** | Profile → Membership | Browse, purchase, and renew prepaid membership plans to unlock higher borrowing limits, longer loan durations, extra renewals, free Premium borrowing, and reservation access. |
| **Reservation Queue & Queue Position** | **Key** | Wishlist & Reservation → Reservation Queue / Queue Detail | Premium members can join a first-come-first-served waitlist for out-of-stock books, check their live queue position, cancel a reservation, and claim 48-hour pickup holds (with strike/30-day ban warnings for uncollected holds). |
| **Book Wishlist & Availability Alerts** | Supporting | Wishlist & Reservation → Wishlist | Save books (up to 50) and automatically receive a notification when a copy becomes available. |
| **Post-Return Ratings & Reviews** | Supporting | My Loans → History / Book Detail | Rate returned books (1–5 stars), write a headline and review, and edit past reviews. |
| **Book Suggestions Portal** | Supporting | Discover → Suggest Book | Request missing books with title, author, ISBN, and academic reason; duplicate requests are grouped as demand votes; track suggestion status or withdraw open requests. |
| **Account Status & Warning Banners** | Supporting | Top of Reader App (Global) | Persistent alerts when an account is restricted, has a debt hold, has a reservation ban, has a membership expiring soon (≤7 days), or has a pickup window ending soon (≤12 hours). |

---

### C. Admin Side (Librarian Mode)

| Feature | Priority | Screen | What It Does |
| :--- | :---: | :--- | :--- |
| **Executive Analytics Dashboard** | **Key** | Dashboard | View live KPIs (circulation, collection utilization, revenue, overdue/debt, demand signals), date-range filters, category borrowing trends, and top/least borrowed book rankings. |
| **Desk Handover & Barcode Scanner** | **Key** | Circulation | Look up pending pickups by pickup code, student ID, or camera barcode scanner; log outbound condition and photos; collect counter fees; confirm full or partial handover. |
| **Desk Return, Condition Check & Fines** | **Key** | Circulation | Scan returned copy barcodes, compare return condition against checkout photos, assess overdue/damage fees, collect payment on the spot or post to student debt, recover lost copies, and correct return conditions if needed. |
| **Mark Lost & Counter Fine Collection** | **Key** | Circulation | Mark unreturned loans as lost (applying replacement fee and restricting the student) and record in-person counter payments for any unpaid student charges. |
| **Catalog Management & ISBN Lookup** | **Key** | Books → Catalog | Add and edit books, auto-fill book details by ISBN, manage covers, and set Standard vs. Premium collection tiers. |
| **Physical Copy Management & Barcode Printing** | **Key** | Books → Copies | Add physical copies, update copy statuses (`Available`, `Damaged`, `Under Repair`, etc.), and print Code 128 barcode labels. |
| **Bulk CSV Book Import** | Supporting | Books → Import | Batch-import books and copies from a CSV file with validation feedback. |
| **Inventory Audit History** | Supporting | Books → History | View the complete history of all copy status and stock changes, filter by type/date/barcode, and export to CSV, Excel, or PDF. |
| **Damage Assessment & Write-Off Slips** | **Key** | Books → Write-Offs | Create formal write-off slips (`WO-YYYY-XXXX`) for lost, irreparable, or obsolete copies with photo evidence; save as draft, cancel, complete, and print slips. |
| **Suggestion Triage & Acquisition Batches** | **Key** | Acquisitions → Suggestions / Batches | Review grouped student book suggestions, reject with a reason (notifying students), add approved titles to named acquisition batches, adjust quantities, export purchase orders, and mark batches as Ordered. |
| **Shipment Receiving & Auto-Cataloging** | **Key** | Acquisitions → Batches | Check in delivered books against ordered batch lines, assign shelf locations, automatically create catalog entries and copy barcodes, and notify the requesting students. |
| **Reservation Queue Oversight** | **Key** | Queues | Monitor reservation queues (grouped by book or flat list), track 48-hour pickup countdowns, cancel reservations with a reason (without penalizing the student), and inspect student strike history. |
| **Due/Overdue Monitoring & Bulk Reminders** | **Key** | Queues | View due and overdue loans grouped by day/week, spot loans nearing the 60-day lost threshold, and send individual or bulk "Remind All" notices. |
| **Student Directory & Account Lifecycle** | **Key** | People | Search students, view their loans, memberships, and strikes, set departing accounts Inactive, and restore Restricted or reactivate Inactive accounts back to Active. |
| **Counter Membership Administration** | Supporting | People (Student Detail) | Sell, renew, or refund student memberships directly at the desk. |
| **Financial Ledger, Manual Receipts & Reversals** | **Key** | Money | View sequential receipts (`RC-YYYY-XXXXXX`) and revenue totals, inspect/print receipts, issue manual receipts with justification, process refund/reversal receipts, filter, and export. |
| **Operational Reports & Exports** | **Key** | Reports | Generate and export Circulation, Fines & Revenues, and Inventory reports to CSV, Excel, and PDF. |

---

## 2. Demo Plan

### 2.1 Run of show (~15 minutes)

| Segment | Time | Presenter |
| :--- | :---: | :--- |
| Intro: problem statement, position statement, target users | 1.5 min | Team leader (also owns one workflow below) |
| **W1** Core borrowing loop | 2.5 min | Owner 1 |
| **W2** Membership upgrade & out-of-stock | 2.5 min | Owner 2 |
| **W3** AI → suggestion → acquisition | 2 min | Owner 3 |
| **W4** Penalties, fines & money | 2.5 min | Owner 4 |
| **W5** Back office: inventory & reporting | 1.5 min | Owner 5 |
| Technical overview: tech stack, C4 diagrams, Spec Kit | 2.5 min | Owner 5 |

### 2.2 Ground rules

- Each owner narrates **both** the Reader and Admin halves of their workflow. No handing over mid-workflow.
- **Three browser windows**, each a separate browser profile: **Admin**, **Student A**, **Student F**. Switch by clicking between them. Admin and Student F are signed in before the demo. Student A starts at the Login screen so W1 can show sign-in live. That is the only live login.

---

### 2.3 W1 — Core Borrowing Loop · 2.5 min · Owner 1

*Student A (non-member) + Admin.*

| # | Side | What happens | Ride-along |
| :-: | :-: | :--- | :--- |
| 1 | Reader | Sign in with Student ID on the Login screen. Role routing lands in Reader mode. | Mention: forgot password, lockout, registration/OTP |
| 2 | Reader | Profile → Active Sessions: "This device" plus the phone. | Profile & avatar |
| 3 | Reader | Discover: search a Vietnamese title without diacritics, filter Standard/Premium, open Book Detail (availability, shelf location, reviews). | Sort, "Popular This Week" |
| 4 | Reader | Scan an ISBN with the phone (or type it) and the record opens. | |
| 5 | Reader | Add a free Standard book and a fee-bearing Premium book to the cart. Set durations, show the limit check and itemized fees. | |
| 6 | Reader | Checkout: the free book gets a 48h pickup code, the Premium book pays online (simulated). | Mention pay-at-counter |
| 7 | Admin | Circulation: look up the pickup code, log condition and photos, confirm handover. | **Bell** fires |
| 8 | Reader | My Loans shows `Borrowed`. Renew online (paid renewal for a non-member on a Premium book). | |
| 9 | Admin | Return: scan the barcode, compare with checkout photos, confirm. *(Owner 4 answers deep questions on this screen.)* | |
| 10 | Reader | Rate and review the returned book, then edit the review. | Reviews |

---

### 2.4 W2 — Membership Upgrade & Out-of-Stock · 2.5 min · Owner 2

*Student A (continues from W1) + Admin. Students B, C, D are seeded and never log in.*

| # | Side | What happens | Ride-along |
| :-: | :-: | :--- | :--- |
| 1 | Reader | Open out-of-stock **Book X**: Reservation is locked to Premium. Wishlist **Book Y** instead. | Wishlist |
| 2 | Reader | Profile → Membership: buy a plan online. Mention that Admin can also sell one at the counter. | Counter membership (mention) |
| 3 | Admin | Money: the membership receipt appears. | |
| 4 | Reader | New perks: borrow a Premium book for free, with an instant pickup code. | |
| 5 | Reader | Reserve Book X and show the queue position. | |
| 6 | Admin | Return Book X (held by Student C). The system auto-holds it for Student A for 48h. | |
| 7 | Reader | **Bell**: notification and pickup code arrive. | Notification inbox, All/Unread |
| 8 | Admin | Queues: show the 48h countdown. Cancel Student D's reservation with a reason (no penalty) and show the next member promoted. Open Student B's strike history and explain the strike → 30-day ban rule. | Strikes |

---

### 2.5 W3 — AI → Suggestion → Acquisition · 2 min · Owner 3

*Student A (now Premium) + Admin.*

| # | Side | What happens | Ride-along |
| :-: | :-: | :--- | :--- |
| 1 | Reader | ShelfHelp AI: describe a thesis topic. Show recommendations with reading order, shelf location and live availability. | |
| 2 | Reader | Send a follow-up to narrow it. Rename a chat and switch between saved chats. | Chat history |
| 3 | Reader | From the cards: Add to Cart (available book), Reserve (out-of-stock book). | |
| 4 | Reader | Ask about a topic **not in the catalog** → **Suggest Book** opens prefilled → submit. Show status and vote grouping. | Suggestions portal |
| 5 | Admin | Acquisitions → Suggestions: reject one with a reason, add the approved title to a batch, export the PO, mark **Ordered**. | |
| 6 | Admin | Receive the shipment: assign shelf location. Catalog entry and barcodes are created and students notified. | |
| 7 | Reader | **Bell**: the suggested book is now in the catalog. Open its Book Detail. | |

---

### 2.6 W4 — Penalties, Fines & Money · 2.5 min · Owner 4

*Student F + Admin. Student F is one student with two seeded loans: one overdue with a damaged copy, one near the lost threshold.*

| # | Side | What happens | Ride-along |
| :-: | :-: | :--- | :--- |
| 1 | Admin | Queues: overdue loans grouped by day/week, spot the near-lost loan, click **Remind All**. Student F's window receives it. | **Bell** |
| 2 | Admin | Circulation: return F's damaged copy. Compare with checkout photos, assess overdue (fine cap) and damage fee, post to student debt. | |
| 3 | Reader | Student F sees the **Debt Hold** banner. My Loans → Fines → pay online → Payment History → save the receipt as PNG. | Banners, receipts |
| 4 | Admin | Money: find the receipt, inspect/print it, issue a linked **Reversal** receipt. | |
| 5 | Admin | Circulation: **Mark Lost** on F's second loan. Replacement fee applied, F restricted. | Counter fine collection (mention) |
| 6 | Reader | Student F sees **Account Restricted** and a checkout attempt is blocked. Pay the replacement fee online. | |
| 7 | Admin | People → Student F: review loans/strikes, run the 3-point clearance checklist, click **Restore Account**. | Student directory, Set Inactive (mention) |

---

### 2.7 W5 — Back Office · 1.5 min · Owner 5

*Admin, with the Student A window used to show reflections.*

| # | Side | What happens | Ride-along |
| :-: | :-: | :--- | :--- |
| 1 | Admin | Books → Catalog: add a book via ISBN lookup, set Standard vs Premium. It appears in Student A's Discover. | |
| 2 | Admin | Books → Copies: add a copy to **Book Y** and print the Code 128 label (print preview). Student A's **bell** fires with the wishlist alert. | Wishlist alert, copy statuses |
| 3 | Admin | Write-Offs: create a `WO-` slip with photo evidence, complete and print it. The copy disappears from Student A's Book Detail. | |
| 4 | Admin | Books → History (filter, export) and Books → Import (prepared CSV with one bad row, to show validation). | Audit history, CSV import |
| 5 | Admin | Dashboard KPIs (includes W2 revenue and W4 fines), then export one Report to PDF. | |

---

## 3. Seeding & Setup

### 3.1 Setup

- **Windows:** three browser profiles (Admin, Student A, Student F) as in 2.2. The phone is the second device for Active Sessions and the ISBN scanner, so sign Student A in on it beforehand.
- **Reset:** run `npm run db:reset` (executes migrations → `seed.sql` with 200 real books → `seed_embeddings.sql` with 200 precomputed `gemini-embedding-001` vectors offline → `seed_demo.sql` → `seed-demo-media.mjs`). Order matters during rehearsal/demo: W1 → W2 (Student A carries over), and W2/W4 → W5 (the wishlist alert and the dashboard numbers).
- **Test on the real demo network beforehand:** ISBN lookup, AI assistant (`GEMINI_API_KEY` in `src/supabase/.env.local`), phone scanner. Registration email only if you plan to show it.
- **Backups:** one recorded video per workflow.

### 3.2 Accounts

*All seeded accounts share password `Password123!`.*

| Account | Credentials (Email / Student ID) | State | Logged in? |
| :--- | :--- | :--- | :---: |
| **Admin** | `admin@shelfhelp.edu.vn` (`Thủ Thư Nhóm 7`) | Librarian account | Yes |
| **Student A** | `student.a@shelfhelp.edu.vn` · `24125101` (`Nguyễn Minh Khang`) | Non-member, clean, no debt. Also signed in on the phone | Starts at Login screen |
| **Student F** | `student.f@shelfhelp.edu.vn` · `24125106` (`Đặng Hải Phong`) | Two overdue loans: `DEMO-STUF-01` (*Numerical methods for engineers*, overdue past fine cap, damaged copy with checkout photos) and `DEMO-STUF-02` (*Classical and object-oriented software engineering*, overdue near 60-day lost threshold) | Yes |
| **Student B** | `student.b@shelfhelp.edu.vn` · `24125102` (`Trần Gia Bảo`) | Premium, 2 expired-hold strikes and an active reservation ban | No (seeded only) |
| **Student C** | `student.c@shelfhelp.edu.vn` · `24125103` (`Lê Hoàng Châu`) | Holds the last copy (`DEMO-BOOKX-01`) of **Book X** (*Software Engineering*) | No |
| **Student D** | `student.d@shelfhelp.edu.vn` · `24125104` (`Phạm Quỳnh Dao`) | Premium, `ready_for_pickup` on **Book Z** (*Predictably Irrational*); **Student E** (`student.e@shelfhelp.edu.vn` · `24125105`) is waiting #1 behind them | No |
| **Other students** | `student.restricted@shelfhelp.edu.vn` (`24125107`), `student.debt@shelfhelp.edu.vn` (`24125108`), `student.inactive@shelfhelp.edu.vn` (`24125109`), plus extra seeded students | Extra overdue loans (for **Remind All**) and 2 demand votes for **Book M** | No |

### 3.3 Books

*Backed by 200 real books (9 fixture books + 191 Open Library books in `src/scripts/real-books-catalog.json`), 152 verified cover images, and 200/200 precomputed embeddings in `src/supabase/seed_embeddings.sql`.*

| Item | Concrete Seeded Title / ISBN-13 / Details |
| :--- | :--- |
| **Book P** *(Standard, free, in stock)* | *Atomic Habits* (`9780735211292`, 3/3 available, `Floor 1 • Shelf A2 (North Wing)`) — alt: *Beyond Einstein Gravity* (`9789400701649`, 3/3 available) |
| **Book Q** *(Premium, fee, in stock)* | *The Design of Everyday Things* (`9780465050659`, 3/5 available, `Floor 2 • Shelf B4 (West Wing)`) — alt: *Software Defined Radio* (`9780470843185`, 3/4 available) |
| **Vietnamese-titled book** *(accent-insensitive search)* | *Phòng trọ ba người* (`9786041005280`, search `"phong tro ba nguoi"`, 3 available) or *15 kỹ năng sinh tồn trong công sở* (`9786046517085`, search `"ky nang sinh ton"`) |
| **Physical ISBN book** *(scanner / manual entry)* | *Atomic Habits* (`9780735211292`), *The Design of Everyday Things* (`9780465050659`), *Clean Code* (`9780132350884`), or *Software Engineering* (`9780071127790`) |
| **Book X** *(Premium, 0 available, on loan to Student C)* | *Software Engineering* (`9780071127790`, Roger S. Pressman & Bruce Maxim, `Floor 2 • Shelf CS-01 (West Wing)`), copy `DEMO-BOOKX-01` borrowed by Student C |
| **Book Y** *(Out of stock, 0 queue — Wishlist in W2 & Add Copy in W5)* | *Hiểu về trái tim* (`9786045855287`, Standard, 0/2 available, 0 queue) — alt: *AIGA professional practices in graphic design* (`9781880559895`, Premium, 0/2 available, 0 queue) |
| **Book Z** *(Out of stock, Student D ready & Student E waiting #1)* | *Predictably Irrational* (`9780061353239`, Standard, 0 available) |
| **AI topic books** *(100% embedded)* | **EN topic** (`"software engineering design and algorithms"`): *Numerical methods for engineers* (`9780070664371`, in stock), *Computer science* (`9780805309003`, in stock), *Software Engineering* (`9780071127790`, out of stock), *Clean Code* (`9780132350884`, out of stock). **VI topic** (`"kiến trúc truyền thống Việt Nam"`): *Tìm hiểu lịch sử kiến trúc Việt Nam*, *Kiến trúc Thăng Long - Hà Nội*, *Hoa văn Việt Nam*. |
| **Book M** *(Not in catalog — AI miss & suggestion)* | *Database Internals: A Deep Dive into How Distributed Data Systems Work* (Alex Petrov, ISBN `9781492040347`, pre-seeded with `demand = 2` pending votes) |
| **Lookup ISBN** *(Not in catalog, resolves via Open Library)* | *The Pragmatic Programmer* (`9780201616224`), *Refactoring* (`9780134757599`), or *Designing Data-Intensive Applications* (`9781491950357`) |
| **Write-off copy** *(Damaged, ready to write off in W5)* | `BK-20011` (*Advances in Computers, Volume 49*, `9780120121403`, status `damaged`) or `BK-20025` (*Software Science and Engineering*, `9789810207762`, status `damaged`) |

### 3.4 Time-dependent state

Anything that depends on time passing can't happen live, so pre-seed it with wide margins so it stays valid for days: strikes and ban (Student B), the near-lost loan (`DEMO-STUF-02`) and the overdue loan past the fine cap (`DEMO-STUF-01`) on Student F, and the extra overdue loans. Seed once via `npm run db:reset`, snapshot, restore.

**Deliberately not seeded:** the membership-expiring and pickup-ending banners (too time-fragile) and a locked-out account (W1 mentions lockout instead).

### 3.5 Files and acquisitions

- **Pre-ordered backup batch for W3:** `Semester 2 2026 — Core CS & Systems Shipment (Ready to Receive)` (`status = ordered`)
- **Extra pending suggestion to reject in W3:** *Outdated Visual Basic 6 Programming Manual* (`Legacy Press`, ISBN `9780000000099`, `demand = 1`)
- **Evidence photos:** `src/scripts/demo-media/demo-checkout-good-{1,2}` (Student F's `DEMO-STUF-01` checkout baseline) and `demo-writeoff-damaged-{1,2}` (write-off evidence)
- **Sample CSV for W5 Import:** generate via `node src/scripts/seed-books.mjs --csv sample-import.csv` and add one invalid row (e.g. malformed ISBN) to demonstrate validation

### 3.6 Pre-demo checklist

1. Run the seed script and take the snapshot.
2. Run the full 15 minutes twice with a timer, restoring the snapshot between runs.
3. Record the backup videos.
4. Pre-open all three windows at their starting screens.

---

## 4. Feature Ownership

Each owner owns the **Reader and Admin halves** of their features and answers implementation questions on them.

| Workflow / Owner | Features owned |
| :--- | :--- |
| **W1 — Owner 1** (Borrowing loop) | Catalog Discovery, Search, Filter & Sort · Book Detail & Shelf Location · Mobile ISBN Barcode Scanner · Multi-Item Borrowing Cart · Checkout & Payment Flow · My Loans Dashboard · Online Loan Renewal · Desk Handover & Barcode Scanner · Post-Return Ratings & Reviews |
| **W2 — Owner 2** (Membership & queues) | Membership Plans & Tier Perks · Counter Membership Administration · Reservation Queue & Queue Position · Reservation Queue Oversight (admin) · Book Wishlist & Availability Alerts · Account Status & Warning Banners · Notification Center & Bell · Strike/ban mechanics |
| **W3 — Owner 3** (AI, acquisitions & accounts) | ShelfHelp AI Research Assistant · Book Suggestions Portal · Suggestion Triage & Acquisition Batches · Shipment Receiving & Auto-Cataloging · Auth cluster: Sign-In/Lockout/Sign-Out, Registration & Email Verification, Password Recovery, Profile/Password/Avatar, Active Sessions |
| **W4 — Owner 4** (Penalties & money) | Desk Return, Condition Check & Fines · Fines Ledger & Online Charge Payment · Payment History & Receipts · Mark Lost & Counter Fine Collection · Due/Overdue Monitoring & Bulk Reminders · Student Directory & Account Lifecycle · Financial Ledger, Manual Receipts & Reversals |
| **W5 — Owner 5** (Back office) | Catalog Management & ISBN Lookup · Physical Copy Management & Barcode Printing · Bulk CSV Book Import · Inventory Audit History · Damage Assessment & Write-Off Slips · Executive Analytics Dashboard · Operational Reports & Exports |

**Tie-breaks**

- The Circulation screen is split: Handover → Owner 1, Return and Mark Lost → Owner 4. Owner 1 narrates the clean return in W1, but Owner 4 answers deep questions about it.
- Banners are shown in W4 (by Owner 4), but Owner 2 owns and explains them.
- Notifications and strikes → Owner 2. Auth → Owner 3.
- Intro → team leader. Tech overview → Owner 5, who should be able to explain the C4 diagrams, tech stack, Spec Kit use, and the API/database overview.