# BSCJ process comparison — notes (10 November 2026)

Files: `BSCJ-process-comparison.pdf` (3 × A4, offline, fonts embedded) · `BSCJ-process-comparison.html` (editable source; its
header comment has the rebuild command) · `process-comparison-assets/` (Inter font and three cropped screenshots of the
fictional demo; replace a PNG and rebuild to update it). Nothing in the application or the running demo was changed.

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

## The page 3 numbers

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

Every page rendered from the final PDF and inspected (no clipping or overlap; page 1 and 3 margins ≥ 13 mm; page 2 screenshots at
about 9–10 pt equivalent); arithmetic recomputed; 3 pages; Inter subset fonts embedded; no links, localhost or QR code; contact details
only from `src/lib/business.ts` (phone/WhatsApp 07494 949648, hello@bscj-solutions.com, www.bscj-solutions.com).

## 30-second spoken explanation

"This is a one-page-at-a-time comparison of how a manual process usually works, with spreadsheets, email and phone calls, and how
it works with our portal. You see your renewals in one list, send one request for occupied or empty properties, and our office
schedules the visit and confirms access. Certificates and invoices sit with the job. Page three is a hypothetical estimate of
admin time: not a promise, just arithmetic you can replace with your own numbers. If you tell me how many jobs you do a month
and how long the admin takes today, we can see whether it's worth a closer look."
