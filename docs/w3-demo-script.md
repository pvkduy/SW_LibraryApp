# ShelfHelp — W3 Demo Script (AI → Suggestion → Acquisition)

Copy-paste-ready prompts and book records verified against the seeded catalog (`src/supabase/seed.sql`, `src/supabase/migrations/0032_demo_seed_routine.sql`) and live Open Library cover lookup (`BookEditorModal.jsx` & `lookup-isbn`).

---

## 1. Normal AI Query (Steps 1–3: Reading Order + Add to Cart + Reserve)

### Prompt 1 — Initial Thesis Query
```text
I'm writing my capstone thesis on software engineering, object-oriented design, and algorithms. Can you recommend books from the library and suggest a reading order?
```
* **Expected results:** Matches a mix of:
  * **Available books (for Add to Cart):** *Introduction to Algorithms*, *Data Structures and Algorithms in C++*, *Data Structures and Algorithms in Java*, *The Mythical Man-Month*, *How to Design Programs*
  * **Out-of-stock books (for Reserve):** *Clean Code*, *Software Engineering*, *Object-Oriented Software Construction*, *Algorithms in C, Parts 1-4*

### Prompt 2 — Follow-Up Narrowing Query
```text
Narrow that down to books that are currently available on the shelf, sorted by highest rating.
```

---

## 2. Unavailable-Topic AI Query (Step 4: Trigger "Suggest Book")

### Prompt — Catalog Miss / Soft Suggestion
```text
I need advanced textbooks on distributed database storage engines, B-trees, LSM-trees, and Raft consensus protocols.
```
* **Why it works:** The seeded catalog contains **0** books on databases or storage engines, so ShelfHelp AI triggers the no-match / soft-suggestion fallback and displays the prefilled **Suggest Book** button.

---

## 3. Two Books to Search in Suggestions

### Book A — Already in Library (Live Catalog Deduplication Warning)
Type the title or ISBN into **New Suggestion** to trigger the yellow *"This book may already be in the library catalog"* card with cover preview and **View in Catalog** button:

| Field | Primary (Checked Out) | Alternative (In Stock) |
| :--- | :--- | :--- |
| **Title** | `Clean Code` | `The Design of Everyday Things` |
| **Author** | `Robert C. Martin` | `Don Norman` |
| **ISBN-13** | `9780132350884` | `9780465050659` |
| **Status** | `0 available` (prompts Reserve / Wishlist) | Available on shelf |

---

### Book B — Not in Library (Verified Cover Lookup)

Both options below are absent from `public.books` and verified live against Open Library (`search.json?isbn=...`, `api/books`, and `covers.openlibrary.org/b/isbn/<isbn>-L.jpg?default=false`).

#### Option 1 — With Pre-Seeded Vote Grouping (matches `docs/demoplan.md`)
*Typing this triggers the blue **"Similar open suggestion(s) found (2 students requested this) → Attach My Vote"** banner.*

| Field | Value |
| :--- | :--- |
| **Title** | `Database Internals: A Deep Dive into How Distributed Data Systems Work` |
| **Author** | `Alex Petrov` |
| **ISBN-13** | `9781492040347` |
| **Year** | `2019` |
| **Category** | `Computer Science & Engineering` |
| **Justification** | `Essential textbook on B-trees, LSM-trees, and distributed storage engines for my capstone thesis and database coursework.` |
| **Verified Cover URL** | `https://covers.openlibrary.org/b/id/14572292-L.jpg` (`cover_i: 14572292`) |

#### Option 2 — Completely Fresh (Not in Catalog & Not in Any Open Suggestion Group)
*Creates a brand-new suggestion group with 1 vote.*

| Field | Value |
| :--- | :--- |
| **Title** | `Designing Data-Intensive Applications` |
| **Author** | `Martin Kleppmann` |
| **ISBN-13** | `9781449373320` |
| **Year** | `2017` |
| **Category** | `Computer Science & Engineering` |
| **Justification** | `Core reference on distributed data systems, replication, and consensus protocols needed for senior thesis research.` |
| **Verified Cover URL** | `https://covers.openlibrary.org/b/id/8434671-L.jpg` (`cover_i: 8434671`) |

---

## 4. Admin Cover Lookup Note (Step 6 / Catalog)

Receiving a shipment line in **Acquisitions** auto-creates the catalog row via SQL without fetching an external cover image. To demonstrate cover lookup on Book B:
1. Open **Admin → Books → Catalog**.
2. Click **Edit** on the newly received book and click **Look up cover** (or click **Add Book** and use **Lookup ISBN** with `9781492040347` / `9781449373320`).
3. Both the client cover lookup (`BookEditorModal.jsx`) and server `lookup-isbn` Edge Function will resolve and preview the Open Library cover automatically.
