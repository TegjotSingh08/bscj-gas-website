# BSCJ process comparison — notes (10 November 2026)

Files: `BSCJ-process-comparison.pdf` (**5 × A4**, offline, fonts embedded) · `BSCJ-at-a-glance.pdf` (the final page alone, 1 × A4,
for handing out or showing first) · `BSCJ-process-comparison.html` (editable source for both; its header comment has the two rebuild
commands, the handout uses `#glance`) · `process-comparison-assets/` (Inter font and three cropped screenshots of the fictional
demo; replace a PNG and rebuild to update it). Nothing in the application or the running demo was changed.

Pages: 1 "How the work gets coordinated" (two vertical flows with people/handoffs and an example back-and-forth loop, labelled A) ·
2 the seven-task comparison · 3 one fictional property, occupied/vacant branch, three demo screenshots · 4 the hypothetical estimate ·
5 "BSCJ at a glance". The page 1 loop is an example only; in the BSCJ flow it shows the office, not the agency, handling a change of
availability or access. Actors on page 1 follow the code: the agency reviews, requests and follows; the office coordinates, checks
certificates and issues invoices; an engineer inspects; "Contractor" appears only in the manual flow.

## Where the BSCJ column comes from

| Row | Evidence |
| --- | --- |
| Renewals | `/portal` dashboard and `/portal/compliance`: overdue / due-in-range / no-date buckets; "work in hand" is the service-specific job detection in `listDueWork`. Dates are those on file (agency-entered, imported, or from a released certificate). |
| Requesting work | Property record holds landlord, tenant, occupancy and access notes; `BookWorkForm` sends one request; price is calculated server-side and shown before submit (no figures printed). |
| Occupied appointments | Tenant scheduling by secure link or reference + postcode; the office can book on the tenant's behalf (`B2B_COMPLETION.md`). **Email delivery to tenants is still in Stage B acceptance**, so the PDF says "secure link" without claiming delivery. |
| Vacant access | `AccessSection` / `job_access`: collect keys, key safe, BSCJ holds keys, arrange with a person. No tenant invited; the office schedules and confirms; key-safe code sealed (AES-256-GCM) and shown only to office and assigned engineer. |
| Progress | `customerStatusLabel`/`describeCustomerStatus` wording, updated by office and engineer actions. |
| Certificates | Agency sees only released certificates; release is an office decision after review; release moves the property's renewal date. |
| Invoices | `/portal/invoices`, "Billed to" (landlord unless agreed otherwise); online payment is not available, invoices are paid as printed. |

Deliberately **not** claimed: automatic scheduling, automatic key collection, automatic reminders, proven email delivery, live
payments, compliance outcomes, production readiness, pricing, billing terms, legal-entity details, adoption or customer numbers.

## The page 4 numbers

There is **no measured evidence** for time saved, so the page is a transparent hypothetical with two scenarios and a blank
template. Every figure is a modelling assumption chosen to be plausible, not derived from data. Active agency staff minutes per
completed job; the BSCJ columns include entering and reviewing information in the portal.

| Task | A today | A BSCJ | B today | B BSCJ |
| --- | --- | --- | --- | --- |
| 1 Finding renewals, deciding what to book | 3 | 2 | 6 | 2 |
| 2 Requesting work, sharing details | 6 | 4 | 12 | 5 |
| 3 Arranging appointment or access (includes chasing the tenant or key holder) | 8 | 5 | 20 | 8 |
| 4 Checking progress of already-arranged jobs (status checks only) | 2 | 1 | 6 | 2 |
| 5 Filing certificates, finding invoices | 4 | 3 | 8 | 4 |
| **Total** | **23** | **15** | **52** | **21** |
| **Saved per job** | | **8** | | **31** |

A = an agency that is already fairly tidy (small saving, 8 min). B = a heavily manual process (31 min). The tasks do not overlap:
chasing a tenant or key holder is in task 3 only; task 4 is only looking up the status of a job already arranged. Hours per month
= minutes saved × jobs ÷ 60 (checked): A 1.3 / 3.3 / 6.7 h and B 5.2 / 12.9 / 25.8 h at 10 / 25 / 50 jobs. Not included: waiting
time, engineer inspection time, tenants' time, any hourly cost or return. One-off set-up (preparing and checking a portfolio file, CSV or
.xlsx; BSCJ sets the column mapping) is kept separate and given no figure. The honest limit: if an agency's real "today" minutes
are lower than scenario A, the saving shrinks; the blank "Your numbers" box is there for that conversation.

## Claims kept conditional

- Tenant self-scheduling: described as a secure link / office booking; delivery of the email is "in testing".
- "Shown in today's demonstration" versus "still being finalised before onboarding": email delivery, online payment (not available),
  certificate-content rules, pricing and billing agreed per agency. No dates or prices given.
- Savings are scenario arithmetic only. The PDF says so on every relevant page.
- Screenshots are fictional demo data; the sample certificate is labelled DEMO — not valid.

## Checks done

Every page of both final PDFs rendered and inspected (flow arrows point down / right, loop arrowheads point into the cards, no
clipping or overlap); arithmetic recomputed; 5 pages and 1 page; Inter subset fonts embedded; no links, localhost or QR code; contact details
only from `src/lib/business.ts` (phone/WhatsApp 07494 949648, hello@bscj-solutions.com, www.bscj-solutions.com).

## Text sizes (honest minimums)

Live text: body copy 10–11.5 pt (page 2 task cells 10 pt, other body 10.5–11.5 pt, the at-a-glance page 11–13 pt); diagram, table and
chip labels 10 pt or more; the only smaller text is the wordmark's "Gas & Heating" line (8 pt) and the page footers (9 pt). Text inside
the three screenshots is raster: at the page-3 scale (about 0.8×) its small descriptions are roughly 8–9 pt equivalent and headings
about 10–11 pt, so it is legible but below the 10 pt target.

## 30-second spoken explanation

"This is a comparison of how a manual process usually works, with spreadsheets, email and phone calls, and how
it works with our portal. You see your renewals in one list, send one request for occupied or empty properties, and our office
schedules the visit and confirms access. Certificates and invoices sit with the job. Page four is a hypothetical estimate of
admin time: not a promise, just arithmetic you can replace with your own numbers. If you tell me how many jobs you do a month
and how long the admin takes today, we can see whether it's worth a closer look."
