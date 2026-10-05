# Onboarding an agency — what works, what is configured, what is blocked

**4 October 2026.** Written from the code as it stands, not from the roadmap.
Each row says which of four states something is in, because the distinction
between "tested here" and "watched working on the pilot" is the one this
project has repeatedly got wrong.

- **Implemented** — the code exists.
- **Locally tested** — the committed suites exercise it against real
  PostgreSQL.
- **Live observed** — somebody watched it work on the deployed pilot.
- **Blocked** — what stands between it and use, and whose decision it is.

---

## The journey, step by step

| Step | Implemented | Locally tested | Live observed | Blocked by |
| --- | --- | --- | --- | --- |
| Configure an agency (account, invitation, password) | Yes | Yes | **Yes** — a pilot agency exists and signs in | — |
| BSCJ records the agency's import profile | Yes | Yes | No | Nothing technical |
| Agency imports its portfolio | Yes — CSV **and .xlsx** | Yes | No | Nothing technical |
| Agency requests work against a property | Yes | Yes | **Yes** — BSCJ-AWZQC6 was raised this way | — |
| Tenant picks an appointment | Yes | Yes | **Yes** — booked 21 Sept, emails delivered | — |
| BSCJ allocates an engineer | Yes | Yes | **Yes** — reassigned 2 Oct through the admin UI | — |
| Engineer completes work and submits a certificate | Yes | Yes | **Yes** — submitted 2 Oct from the deployed app | — |
| Admin reviews the stored PDF | Yes | Yes | **Yes** — retrieved and read 4 Oct | — |
| Admin **releases** the certificate | Yes | Yes | **No** | A deliberate decision to release something real. The pending test document must never be the one released |
| Agency opens a released certificate | Yes | Yes | **No** | Depends on a release happening |
| Invoice is raised and issued | Yes | Yes | **No** — and cannot be | **BSCJ facts**: legal entity, invoice footer, payment terms |
| Renewals are tracked and visible | Yes | Yes | **Yes** — the renewals page shows the pilot property | — |

**Nothing in the journey is missing code.** The two gaps that stop a complete
demonstration are a decision (release something) and a set of facts (invoice
configuration). Both are the owner's.

---

## Import — what is actually supported

| Format | Read? | Notes |
| --- | --- | --- |
| `.csv` | **Yes** | BOM, any line ending, quoted fields with commas and newlines |
| `.xlsx` | **Yes** | Multiple sheets, preamble rows, pooled strings, date cells, sparse grids |
| `.xls` (old binary) | **No** | Refused by name. A different format and a different parser |
| `.numbers`, `.ods` | **No** | Refused by name, with what to do |
| PDF, scans, screenshots, photographs | **No**, and not claimed | See below |

**Limits are refusals, never truncation.** 500 data rows and 2 MB per file; a
larger portfolio is split and imported in parts, and nothing is lost between
them. Silently reading the first 500 rows of a 900-row file would be the worst
possible outcome.

### What a workbook is asked, rather than guessed

- **Which sheet**, whenever more than one has content. Each is shown with its
  size, its first row and where its headings look to be. A `Portfolio 2026`
  beside an `Archive 2024` is the ordinary case and picking the first would
  import last year over this year silently.
- **Which row carries the headings**, whenever fewer than three recognised
  headings are found. Rows above the chosen one are skipped *and shown*, so
  somebody can notice if one of them was data.

### What the spreadsheet has already damaged

Excel stores `07512851193` typed into a General cell as the **number**
7512851193. The leading zero is gone from the file before anybody uploads it.

**Nothing adds it back.** A zero this software invented would be a telephone
number nobody can ring, printed on a gas safety record. The preview names the
row and column, says what happened, and tells the agency to format the column
as text and export again — or to correct it after importing. The value goes
through unchanged either way, so the import is still possible with the damage
visible.

This applies to telephone numbers and postcodes. A house number stored as a
number is not flagged: `12` is twelve and has no zero to lose.

### Documents that are not spreadsheets

A PDF portfolio, a scan or a photograph of a list is **not supported and is
not advertised as supported**. Extraction from those is a different project
with different failure modes, and a plausible-looking wrong address is worse
than a refusal.

The assisted route is the one that already exists: BSCJ opens the document,
puts the data into the CSV template, and imports that — once. After that the
agency exports to .xlsx or .csv and the profile does the rest. If extraction
is ever added, its output must pass through this same preview, the same
validation and the same confirmation, because the review step is what makes a
machine-read file safe to trust.

---

## How BSCJ adapts the product to another agency

No code. Six settings, per agency, at **Admin → Agencies → (agency) → import
profile**, and they answer the questions a spreadsheet raises that its
headings cannot:

| Setting | What it decides |
| --- | --- |
| **Column mapping** | Which of their headings carries which field. `PC` → postcode, `Mob` → landlord phone |
| **Address composition** | Whether to trust their separate columns, split one combined field, or prefer the split |
| **Date interpretation** | Day-first or month-first. `03/04/2027` is two different dates |
| **Second name column** | Whether "Occupier" means a tenant or somebody unconfirmed. Unconfirmed creates **no tenancy**, because a tenancy asserts somebody lives there |
| **Missing landlord contact** | Hold the row, or record the landlord without contact details |
| **Notes** | What BSCJ noticed about this export. Internal; never shown to the agency |

The profile is **shown in full on every preview**, so the agency can see how
their file was read, and it is **BSCJ's to set, not theirs** — an agent cannot
change what a column is taken to mean.

A saved profile is reused on every later import. Since 5 October 2026 the
preview also **warns when the file no longer fits the saved settings** — a
heading BSCJ mapped is missing, or the file has headings nothing recognises
(`describeProfileDrift`). It warns rather than blocks, and it compares headings
only; before that date this paragraph claimed a staleness check that did not
exist beyond detecting an edited profile between preview and commit.

### Two worked examples, both fictional

Driven through the real screens on a disposable database, 4 October 2026:

- **Agency A** — three sheets, a title and a date stamp above the headings,
  one combined address column beside a separate postcode column, a date
  column, and a phone Excel had already damaged. Result: the sheet was chosen
  from three, 6 of 6 columns mapped with no profile at all, **2 properties to
  add, 0 refused**, and the damaged phone reported.
- **Agency B** — one sheet, separate address columns, headings `House / Road /
  City / PC / Landlord / Email / Tenant / Tenant phone`. Result: 6 of 8
  headings matched by the standard aliases; `PC` and `Email` did not
  (checked against `columnFor`, 5 Oct 2026 — an earlier draft said "two
  others" and "those three", which was wrong; `Email` is deliberately
  ambiguous between landlord and tenant). **This is the case the profile
  exists for** — BSCJ maps those two once and every later import works.

Neither agency is named anywhere in the code, and no branch knows which is
which. What differs is a row of data.

---

## Remaining blockers, each with its owner

| Blocker | Whose | Specific next action |
| --- | --- | --- |
| **Agent pricing figures** | BSCJ | Agree the tier figures. Until then no agency can be quoted, and `/letting-agents` stays unpublished (`BSCJ_AGENCY_PAGE` absent, 404 on the pilot). This is the only chain that is complete, tested and cannot be exercised at all |
| **Legal entity, invoice footer, payment terms** | BSCJ | Enter at Admin → Business details. `canIssueInvoices()` refuses until they are present. Incorporation was expected around 4–5 October 2026 |
| **Release a real certificate live** | BSCJ | Release one on the pilot — **not** the pending `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` document, which certifies nothing |
| **Agency document access, live** | — | Follows automatically from the release above |
| **Storage driver identity** | BSCJ | Confirm a Blob store is attached and holds an object, or check that `BLOB_READ_WRITE_TOKEN` is present. Storage demonstrably works; what is unconfirmed is which driver |

---

## Optional, and deliberately not done

- Detecting a *workbook-shape* change between imports (sheet renamed, headings
  moved). The existing stale-profile check covers mapping drift; this would
  extend it.
- Remembering a preferred sheet name per agency, so a workbook whose portfolio
  tab is always called the same thing skips the question.
- Extraction from PDFs and scans. A separate project; see above.
